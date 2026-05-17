import { Fragment, useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  BookOpen,
  ChevronRight,
  CreditCard,
  DollarSign,
  FileText,
  Landmark,
  Plus,
  Printer,
  RefreshCw,
  Save,
  Search,
  Truck,
  UserRound,
  UsersRound,
  XCircle,
} from "lucide-react";
import API_BASE_URL from "../config";
import { useAuth, useAuthFetch } from "../AuthContext";
import {
  DepartmentBadge,
  DepartmentFilter,
  useDepartmentFilter,
} from "../components/DepartmentFilter";
import {
  creditInvoiceToPrintable,
  printCreditSaleInvoice,
  printReport,
} from "../printing";
import { useSettings } from "../SettingsContext";

type Tab = "ar" | "aging" | "vendors" | "cash" | "controls";
type PeriodMode = "all" | "month" | "months" | "dates" | "year";

interface CreditInvoice {
  id: number;
  serial_no: string;
  customer_id: number;
  customer_name: string;
  invoice_date: string;
  due_date: string;
  subtotal?: number;
  discount_amount?: number;
  tax_amount?: number;
  total_amount: number;
  returned_amount?: number;
  amount_paid: number;
  balance_due: number;
  status: string;
  notes?: string | null;
  department_id?: number | null;
  department_name?: string | null;
  department_type?: string | null;
  items?: CreditInvoiceItem[];
}

interface CreditInvoiceItem {
  id?: number;
  part_id?: number;
  part_name?: string;
  quantity: number | string;
  returned_quantity?: number | string;
  returnable_quantity?: number | string;
  unit_price: number | string;
  cost_price?: number | string;
  subtotal: number | string;
}

interface Supplier {
  id: number;
  name: string;
  phone?: string;
  email?: string;
  address?: string;
  contact_person?: string;
  notes?: string;
  is_active: boolean;
  created_at?: string;
  updated_at?: string;
}

interface PurchaseItem {
  id?: number;
  part_id?: number;
  part_name?: string;
  quantity: number | string;
  unit_cost: number | string;
  subtotal: number | string;
}

interface PurchaseRecord {
  id: number;
  purchase_number: string;
  supplier: string;
  location_id?: number;
  location_name?: string;
  total_amount: number | string;
  amount_paid: number | string;
  payment_status: string;
  payment_method?: string | null;
  notes?: string | null;
  created_by?: string | null;
  created_at: string;
  item_count?: number;
  items?: PurchaseItem[];
}

interface InternalTransferLedger {
  id: number;
  reference: string;
  from_department_id?: number | null;
  to_department_id?: number | null;
  from_department?: string;
  from_department_type?: string;
  to_department?: string;
  to_department_type?: string;
  part_name?: string;
  quantity: number;
  unit_cost: number;
  amount: number;
  status: string;
  accounting_enabled?: boolean;
  accounting_posted_at?: string | null;
  created_at: string;
  confirmed_at?: string | null;
}

interface InternalVendorLedger {
  key: string;
  name: string;
  from_department_id?: number | null;
  from_department_type?: string | null;
  receivingDepartments: string[];
  transfers: InternalTransferLedger[];
  total: number;
  latestDate: string;
}

interface Customer {
  id: number;
  name: string;
  phone?: string;
  email?: string;
  address?: string;
  credit_limit: number;
  current_balance: number;
  is_active: boolean;
  department_id?: number | null;
  department_name?: string | null;
  department_type?: string | null;
}

interface JournalEntry {
  id: number;
  entry_date: string;
  reference: string;
  description: string;
  debit_account: string;
  credit_account: string;
  amount: number;
  module: string;
  department_id?: number | null;
  department_name?: string | null;
  department_type?: string | null;
}

interface ChartAccount {
  id: number;
  name: string;
  type: "assets" | "liabilities" | "equity" | "revenues" | "expenses";
  is_active: boolean;
}

interface CustomerLedger {
  id: number;
  ledger_type?: "customer" | "internal_receivable";
  name: string;
  phone?: string;
  email?: string;
  address?: string;
  credit_limit: number;
  current_balance: number;
  is_active: boolean;
  department_id?: number | null;
  department_name?: string | null;
  department_type?: string | null;
  total: number;
  open: number;
  overdue: number;
  count: number;
  invoices: CreditInvoice[];
  transfers?: InternalTransferLedger[];
  owner_department_name?: string | null;
}

interface CashLedgerTransaction {
  date: string;
  reference: string;
  description: string;
  section: string;
  section_label: string;
  direction: "inflow" | "outflow";
  cash_account: string;
  module: string;
  entry_type: string;
  department_id?: number | null;
  department_name?: string | null;
  department_type?: string | null;
  amount: number;
  journal_ids: number[];
}

interface CashLedgerSection {
  key: string;
  label: string;
  direction: "inflow" | "outflow";
  total: number;
  count: number;
}

interface CashLedgerDay {
  date: string;
  total_inflow: number;
  total_outflow: number;
  net_flow: number;
  sections: CashLedgerSection[];
  transactions: CashLedgerTransaction[];
}

interface CashLedgerData {
  cash_accounts: string[];
  summary: {
    total_inflow: number;
    total_outflow: number;
    net_flow: number;
    cash_sales: number;
    credit_receipts: number;
    expenses: number;
    purchases: number;
    cash_returns: number;
    transaction_count: number;
  };
  days: CashLedgerDay[];
  transactions: CashLedgerTransaction[];
}

const emptyCashLedger: CashLedgerData = {
  cash_accounts: [],
  summary: {
    total_inflow: 0,
    total_outflow: 0,
    net_flow: 0,
    cash_sales: 0,
    credit_receipts: 0,
    expenses: 0,
    purchases: 0,
    cash_returns: 0,
    transaction_count: 0,
  },
  days: [],
  transactions: [],
};

const fmt = (n: number | string) =>
  Number(n || 0).toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

const invoiceNetAmount = (invoice: Pick<CreditInvoice, "total_amount" | "returned_amount">) =>
  Math.max(
    0,
    Number(invoice.total_amount || 0) - Number(invoice.returned_amount || 0),
  );

const todayYmd = () => new Date().toISOString().slice(0, 10);
const currentMonthValue = () => todayYmd().slice(0, 7);
const firstDayOfCurrentMonth = () => `${currentMonthValue()}-01`;

function shiftMonthValue(value: string, offset: number) {
  const [year, month] = (value || currentMonthValue()).split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1 + offset, 1));
  return date.toISOString().slice(0, 7);
}

function daysLate(dueDate?: string) {
  if (!dueDate) return 0;
  return Math.max(
    0,
    Math.floor(
      (new Date(todayYmd()).getTime() - new Date(dueDate).getTime()) / 86400000,
    ),
  );
}

function agingBucket(invoice: CreditInvoice) {
  const late = daysLate(invoice.due_date);
  if (late <= 0) return "Current";
  if (late <= 30) return "1-30 Days";
  if (late <= 60) return "31-60 Days";
  if (late <= 90) return "61-90 Days";
  return "90+ Days";
}

function InvoiceItemsBreakdown({ invoice }: { invoice: CreditInvoice }) {
  const items = Array.isArray(invoice.items) ? invoice.items : [];

  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_260px]">
      <div>
        <div className="mb-2 flex items-center justify-between gap-3">
          <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
            Hidden invoice items
          </p>
          <span className="rounded-full bg-white px-2 py-1 text-[10px] font-extrabold uppercase text-slate-400 ring-1 ring-slate-200">
            {items.length} line{items.length === 1 ? "" : "s"}
          </span>
        </div>
        {items.length > 0 ? (
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
            <table className="w-full min-w-[620px] text-left text-xs">
              <thead className="border-b border-slate-100 bg-slate-50">
                <tr>
                  <th className="px-4 py-2 text-[10px] font-extrabold uppercase text-slate-400">
                    Item
                  </th>
                  <th className="px-4 py-2 text-right text-[10px] font-extrabold uppercase text-slate-400">
                    Qty
                  </th>
                  <th className="px-4 py-2 text-right text-[10px] font-extrabold uppercase text-slate-400">
                    Returned
                  </th>
                  <th className="px-4 py-2 text-right text-[10px] font-extrabold uppercase text-slate-400">
                    Unit
                  </th>
                  <th className="px-4 py-2 text-right text-[10px] font-extrabold uppercase text-slate-400">
                    Total
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.map((item, index) => (
                  <tr key={`${item.id || item.part_id || item.part_name}-${index}`}>
                    <td className="px-4 py-2">
                      <p className="font-extrabold uppercase text-slate-800">
                        {item.part_name || "Unnamed item"}
                      </p>
                      {item.part_id && (
                        <p className="font-mono text-[10px] text-slate-400">
                          Part #{item.part_id}
                        </p>
                      )}
                    </td>
                    <td className="px-4 py-2 text-right font-mono font-bold text-slate-700">
                      {item.quantity}
                    </td>
                    <td className="px-4 py-2 text-right font-mono font-bold text-amber-600">
                      {item.returned_quantity || 0}
                    </td>
                    <td className="px-4 py-2 text-right font-mono font-bold text-slate-700">
                      ${fmt(item.unit_price)}
                    </td>
                    <td className="px-4 py-2 text-right font-mono font-extrabold text-blue-600">
                      ${fmt(item.subtotal)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="rounded-xl border border-dashed border-slate-200 bg-white px-4 py-5 text-sm font-bold text-slate-400">
            No line items are attached to this invoice record.
          </div>
        )}
      </div>
      <div className="rounded-xl border border-slate-200 bg-white p-4 text-xs">
        <p className="mb-3 text-[10px] font-bold uppercase tracking-wider text-slate-400">
          Invoice totals
        </p>
        <div className="space-y-2">
          <div className="flex justify-between gap-3">
            <span className="text-slate-500">Subtotal</span>
            <span className="font-mono font-bold text-slate-800">
              ${fmt(invoice.subtotal ?? invoice.total_amount)}
            </span>
          </div>
          <div className="flex justify-between gap-3">
            <span className="text-slate-500">Discount</span>
            <span className="font-mono font-bold text-orange-500">
              ${fmt(invoice.discount_amount || 0)}
            </span>
          </div>
          <div className="flex justify-between gap-3">
            <span className="text-slate-500">Tax</span>
            <span className="font-mono font-bold text-slate-800">
              ${fmt(invoice.tax_amount || 0)}
            </span>
          </div>
          <div className="flex justify-between gap-3">
            <span className="text-slate-500">Returned</span>
            <span className="font-mono font-bold text-amber-600">
              ${fmt(invoice.returned_amount || 0)}
            </span>
          </div>
          <div className="flex justify-between gap-3 border-t border-slate-200 pt-2">
            <span className="font-extrabold text-slate-700">Balance</span>
            <span className="font-mono font-extrabold text-blue-600">
              ${fmt(invoice.balance_due)}
            </span>
          </div>
        </div>
      </div>
    </div>
  );
}

function StatCard({
  label,
  value,
  sub,
  icon: Icon,
  tone = "blue",
}: {
  label: string;
  value: string;
  sub: string;
  icon: React.ElementType;
  tone?: "blue" | "red" | "slate" | "purple" | "green";
}) {
  const toneClass = {
    blue: "border-l-blue-600 text-blue-600",
    red: "border-l-red-500 text-red-500",
    slate: "border-l-slate-300 text-slate-500",
    purple: "border-l-violet-500 text-violet-600",
    green: "border-l-emerald-500 text-emerald-600",
  }[tone];

  return (
    <div
      className={`min-h-[122px] rounded-xl border border-slate-200 border-l-4 ${toneClass} bg-white p-5 shadow-sm`}
    >
      <div className="flex items-start justify-between">
        <p className="text-[11px] font-extrabold uppercase tracking-wide text-slate-400">
          {label}
        </p>
        <Icon size={17} className={toneClass.split(" ").at(-1)} />
      </div>
      <p className="mt-3 font-mono text-2xl font-extrabold text-slate-900">
        {value}
      </p>
      <p className="mt-2 text-[11px] font-medium uppercase text-slate-400">
        {sub}
      </p>
    </div>
  );
}

function SearchBox({
  value,
  onChange,
  placeholder,
  className = "",
}: {
  value: string;
  onChange: (value: string) => void;
  placeholder: string;
  className?: string;
}) {
  return (
    <div className={`relative ${className}`}>
      <Search
        size={17}
        className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-400"
      />
      <input
        value={value}
        onChange={(event) => onChange(event.target.value)}
        placeholder={placeholder}
        className="h-12 w-full rounded-lg border border-slate-200 bg-white pl-11 pr-4 text-sm font-semibold text-slate-700 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
      />
    </div>
  );
}

function cashSectionStyle(section: string, direction: "inflow" | "outflow") {
  const base =
    direction === "inflow"
      ? "bg-emerald-50 text-emerald-700 border-emerald-100"
      : "bg-red-50 text-red-700 border-red-100";
  return (
    {
      cash_sales: "bg-blue-50 text-blue-700 border-blue-100",
      credit_receipts: "bg-emerald-50 text-emerald-700 border-emerald-100",
      cash_returns: "bg-amber-50 text-amber-700 border-amber-100",
      purchases: "bg-violet-50 text-violet-700 border-violet-100",
      expenses: "bg-red-50 text-red-700 border-red-100",
    }[section] || base
  );
}

async function readApiResponse(res: Response) {
  const text = await res.text();
  if (!text) return {};
  try {
    return JSON.parse(text);
  } catch {
    return {
      error: res.ok
        ? "Server returned an invalid response."
        : `Server returned ${res.status} ${res.statusText}. Please refresh and try again.`,
    };
  }
}

export default function Ledgers() {
  const authFetch = useAuthFetch();
  const { settings } = useSettings();
  const { canManageUsers, isManagement, user } = useAuth();
  const departmentFilter = useDepartmentFilter();
  const [activeTab, setActiveTab] = useState<Tab>("ar");
  const [invoices, setInvoices] = useState<CreditInvoice[]>([]);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [purchases, setPurchases] = useState<PurchaseRecord[]>([]);
  const [internalTransfers, setInternalTransfers] = useState<InternalTransferLedger[]>([]);
  const [journals, setJournals] = useState<JournalEntry[]>([]);
  const [chartAccounts, setChartAccounts] = useState<ChartAccount[]>([]);
  const [cashLedger, setCashLedger] = useState<CashLedgerData>(emptyCashLedger);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [customerSearch, setCustomerSearch] = useState("");
  const [customerStatusFilter, setCustomerStatusFilter] = useState<
    "active" | "all" | "blocked"
  >("active");
  const [vendorSearch, setVendorSearch] = useState("");
  const [selectedCustomerId, setSelectedCustomerId] = useState<number | null>(null);
  const [expandedCashKey, setExpandedCashKey] = useState<string | null>(null);
  const [expandedLedgerInvoiceId, setExpandedLedgerInvoiceId] = useState<
    number | null
  >(null);
  const [expandedVendorId, setExpandedVendorId] = useState<number | null>(null);
  const [expandedInternalVendorKey, setExpandedInternalVendorKey] = useState<
    string | null
  >(null);
  const [cashFrom, setCashFrom] = useState("");
  const [cashTo, setCashTo] = useState("");
  const [periodMode, setPeriodMode] = useState<PeriodMode>("all");
  const [periodMonth, setPeriodMonth] = useState(currentMonthValue());
  const [periodMonthFrom, setPeriodMonthFrom] = useState(currentMonthValue());
  const [periodMonthTo, setPeriodMonthTo] = useState(currentMonthValue());
  const [periodDateFrom, setPeriodDateFrom] = useState(firstDayOfCurrentMonth());
  const [periodDateTo, setPeriodDateTo] = useState(todayYmd());
  const [periodYear, setPeriodYear] = useState(todayYmd().slice(0, 4));
  const [showCustomerForm, setShowCustomerForm] = useState(false);
  const [editingCustomerId, setEditingCustomerId] = useState<number | null>(null);
  const [customerForm, setCustomerForm] = useState({
    name: "",
    phone: "",
    email: "",
    address: "",
    credit_limit: "1000",
  });
  const [showSupplierForm, setShowSupplierForm] = useState(false);
  const [showJournalForm, setShowJournalForm] = useState(false);
  const [journalForm, setJournalForm] = useState({
    entry_date: todayYmd(),
    reference: "",
    description: "",
    debit_account_id: "",
    credit_account_id: "",
    amount: "",
    entry_type: "correction",
  });
  const [supplierForm, setSupplierForm] = useState({
    name: "",
    phone: "",
    email: "",
    address: "",
    contact_person: "",
    notes: "",
  });
  const selectedDepartmentQuery = departmentFilter.queryValue;

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const cashParams = new URLSearchParams();
      if (cashFrom) cashParams.set("from", cashFrom);
      if (cashTo) cashParams.set("to", cashTo);
      if (selectedDepartmentQuery)
        cashParams.set("department_id", selectedDepartmentQuery);
      const cashUrl = `${API_BASE_URL}/api/cash-ledger${
        cashParams.toString() ? `?${cashParams.toString()}` : ""
      }`;
      const creditParams = new URLSearchParams();
      if (selectedDepartmentQuery)
        creditParams.set("department_id", selectedDepartmentQuery);
      const customerParams = new URLSearchParams({ include_inactive: "true" });
      if (selectedDepartmentQuery)
        customerParams.set("department_id", selectedDepartmentQuery);
      const journalParams = new URLSearchParams();
      if (selectedDepartmentQuery)
        journalParams.set("department_id", selectedDepartmentQuery);
      const transferParams = new URLSearchParams();
      if (selectedDepartmentQuery)
        transferParams.set("department_id", selectedDepartmentQuery);
      const [
        cashRes,
        creditRes,
        customerRes,
        supplierRes,
        purchaseRes,
        internalTransferRes,
        journalRes,
        accountsRes,
      ] = await Promise.all([
        authFetch(cashUrl),
        authFetch(
          `${API_BASE_URL}/api/credit-sales${
            creditParams.toString() ? `?${creditParams.toString()}` : ""
          }`,
        ),
        authFetch(`${API_BASE_URL}/api/customers?${customerParams.toString()}`),
        authFetch(`${API_BASE_URL}/api/suppliers?include_inactive=true`),
        authFetch(`${API_BASE_URL}/api/purchases`),
        authFetch(
          `${API_BASE_URL}/api/internal-transfer-ledger${
            transferParams.toString() ? `?${transferParams.toString()}` : ""
          }`,
        ),
        authFetch(
          `${API_BASE_URL}/api/journal-entries${
            journalParams.toString() ? `?${journalParams.toString()}` : ""
          }`,
        ),
        authFetch(`${API_BASE_URL}/api/chart-of-accounts`),
      ]);
      if (cashRes.ok) setCashLedger(await cashRes.json());
      if (creditRes.ok) setInvoices(await creditRes.json());
      if (customerRes.ok) setCustomers(await customerRes.json());
      if (supplierRes.ok) setSuppliers(await supplierRes.json());
      if (purchaseRes.ok) setPurchases(await purchaseRes.json());
      if (internalTransferRes.ok) setInternalTransfers(await internalTransferRes.json());
      if (journalRes.ok) setJournals(await journalRes.json());
      if (accountsRes.ok) setChartAccounts(await accountsRes.json());
    } finally {
      setLoading(false);
    }
  }, [authFetch, cashFrom, cashTo, selectedDepartmentQuery]);

  useEffect(() => {
    load();
  }, [load]);

  const monthKey = todayYmd().slice(0, 7);
  const activeDepartmentId =
    selectedDepartmentQuery && selectedDepartmentQuery !== "all"
      ? Number(selectedDepartmentQuery)
      : !isManagement
        ? user?.department_id || null
        : null;
  const accountingTransfers = useMemo(
    () =>
      internalTransfers.filter(
        (transfer) =>
          transfer.accounting_enabled &&
          String(transfer.status || "").toLowerCase() === "received",
      ),
    [internalTransfers],
  );
  const internalReceivableTransfers = useMemo(
    () =>
      accountingTransfers.filter(
        (transfer) =>
          !activeDepartmentId ||
          Number(transfer.from_department_id) === Number(activeDepartmentId),
      ),
    [accountingTransfers, activeDepartmentId],
  );
  const internalPayableTransfers = useMemo(
    () =>
      accountingTransfers.filter(
        (transfer) =>
          !activeDepartmentId ||
          Number(transfer.to_department_id) === Number(activeDepartmentId),
      ),
    [accountingTransfers, activeDepartmentId],
  );
  const internalVendorLedgers = useMemo(() => {
    const map = new Map<string, InternalVendorLedger>();

    internalPayableTransfers.forEach((transfer) => {
      const key =
        transfer.from_department_id !== undefined &&
        transfer.from_department_id !== null
          ? `department-${transfer.from_department_id}`
          : `name-${transfer.from_department || "internal-vendor"}`;
      const current =
        map.get(key) ||
        ({
          key,
          name: transfer.from_department || "Internal Vendor",
          from_department_id: transfer.from_department_id,
          from_department_type: transfer.from_department_type,
          receivingDepartments: [],
          transfers: [],
          total: 0,
          latestDate: "",
        } as InternalVendorLedger);
      const receiving = transfer.to_department || "Receiving department";
      if (!current.receivingDepartments.includes(receiving)) {
        current.receivingDepartments.push(receiving);
      }
      const date = (transfer.confirmed_at || transfer.created_at || "").slice(0, 10);
      current.latestDate =
        !current.latestDate || date > current.latestDate ? date : current.latestDate;
      current.total += Number(transfer.amount || 0);
      current.transfers = [...current.transfers, transfer].sort((a, b) =>
        (b.confirmed_at || b.created_at || "").localeCompare(
          a.confirmed_at || a.created_at || "",
        ),
      );
      map.set(key, current);
    });

    return Array.from(map.values()).sort(
      (a, b) => b.total - a.total || a.name.localeCompare(b.name),
    );
  }, [internalPayableTransfers]);

  const customerLedgers = useMemo(() => {
    const map = new Map<number, CustomerLedger>();
    customers.forEach((customer) => {
      map.set(customer.id, {
        id: customer.id,
        name: customer.name,
        phone: customer.phone,
        email: customer.email,
        address: customer.address,
        credit_limit: Number(customer.credit_limit || 0),
        current_balance: Number(customer.current_balance || 0),
        is_active: customer.is_active !== false,
        department_id: customer.department_id,
        department_name: customer.department_name,
        department_type: customer.department_type,
        total: 0,
        open: 0,
        overdue: 0,
        count: 0,
        invoices: [],
      });
    });

    invoices.forEach((invoice) => {
      const key = Number(invoice.customer_id || 0);
      const current =
        map.get(key) ||
        ({
          id: key,
          name: invoice.customer_name || `Customer ${invoice.customer_id}`,
          credit_limit: 0,
          current_balance: 0,
          is_active: true,
          department_id: invoice.department_id,
          department_name: invoice.department_name,
          department_type: invoice.department_type,
          total: 0,
          open: 0,
          overdue: 0,
          count: 0,
          invoices: [],
        } as CustomerLedger);
      current.total += Number(invoice.total_amount || 0);
      if (!current.department_id && invoice.department_id) {
        current.department_id = invoice.department_id;
        current.department_name = invoice.department_name;
        current.department_type = invoice.department_type;
      }
      current.open += Number(invoice.balance_due || 0);
      current.overdue +=
        daysLate(invoice.due_date) > 0 ? Number(invoice.balance_due || 0) : 0;
      current.count += 1;
      current.invoices.push(invoice);
      map.set(key, current);
    });
    const internalMap = new Map<number, CustomerLedger>();
    internalReceivableTransfers.forEach((transfer) => {
      const fromId = Number(transfer.from_department_id || 0);
      const toId = Number(transfer.to_department_id || 0);
      const key = -Math.abs(fromId * 100000 + toId || transfer.id);
      const ownerName = transfer.from_department || "Sending department";
      const counterpartyName = transfer.to_department || "Receiving department";
      const displayName =
        isManagement && !activeDepartmentId
          ? `${counterpartyName} from ${ownerName}`
          : counterpartyName;
      const current =
        internalMap.get(key) ||
        ({
          id: key,
          ledger_type: "internal_receivable",
          name: displayName,
          credit_limit: 0,
          current_balance: 0,
          is_active: true,
          department_id: transfer.from_department_id,
          department_name: ownerName,
          department_type: transfer.from_department_type,
          total: 0,
          open: 0,
          overdue: 0,
          count: 0,
          invoices: [],
          transfers: [],
          owner_department_name: ownerName,
        } as CustomerLedger);
      current.total += Number(transfer.amount || 0);
      current.open += Number(transfer.amount || 0);
      current.count += 1;
      current.transfers = [...(current.transfers || []), transfer];
      internalMap.set(key, current);
    });
    return Array.from(map.values()).sort(
      (a, b) =>
        Number(b.is_active) - Number(a.is_active) ||
        b.open - a.open ||
        a.name.localeCompare(b.name),
    ).concat(
      Array.from(internalMap.values()).sort(
        (a, b) => b.open - a.open || a.name.localeCompare(b.name),
      ),
    );
  }, [
    activeDepartmentId,
    customers,
    internalReceivableTransfers,
    invoices,
    isManagement,
  ]);

  const internalReceivableTotal = internalReceivableTransfers.reduce(
    (sum, transfer) => sum + Number(transfer.amount || 0),
    0,
  );
  const arOpen =
    invoices.reduce((sum, invoice) => sum + Number(invoice.balance_due || 0), 0) +
    internalReceivableTotal;
  const arOverdue = customerLedgers.reduce((sum, ledger) => sum + ledger.overdue, 0);
  const thisMonth = invoices
    .filter((invoice) => invoice.invoice_date?.slice(0, 7) === monthKey)
    .reduce((sum, invoice) => sum + invoiceNetAmount(invoice), 0);
  const writtenOff = invoices
    .filter((invoice) => invoice.status?.toLowerCase() === "written_off")
    .reduce((sum, invoice) => sum + Number(invoice.balance_due || invoice.total_amount || 0), 0);

  const selectedLedger =
    customerLedgers.find((ledger) => ledger.id === selectedCustomerId) || null;

  useEffect(() => {
    if (
      selectedCustomerId &&
      !customerLedgers.some((ledger) => ledger.id === selectedCustomerId)
    ) {
      setSelectedCustomerId(null);
    }
  }, [customerLedgers, selectedCustomerId]);

  const filteredCustomers = customerLedgers.filter((ledger) => {
    const haystack = `${ledger.name} ${ledger.phone || ""} ${ledger.email || ""} ${
      ledger.address || ""
    } ${
      ledger.owner_department_name || ""
    }`.toLowerCase();
    const matchesStatus =
      customerStatusFilter === "all" ||
      (customerStatusFilter === "active" && ledger.is_active) ||
      (customerStatusFilter === "blocked" && !ledger.is_active);
    return matchesStatus && haystack.includes(customerSearch.toLowerCase());
  });

  const periodLabel = useMemo(() => {
    if (periodMode === "month") return `Month ${periodMonth || "not set"}`;
    if (periodMode === "months") {
      const from = periodMonthFrom || "not set";
      const to = periodMonthTo || from;
      return from === to ? `Month ${from}` : `Months ${from} to ${to}`;
    }
    if (periodMode === "dates") {
      const from = periodDateFrom || "start";
      const to = periodDateTo || "end";
      return `Dates ${from} to ${to}`;
    }
    if (periodMode === "year") return `Year ${periodYear || "not set"}`;
    return "All dates";
  }, [
    periodDateFrom,
    periodDateTo,
    periodMode,
    periodMonth,
    periodMonthFrom,
    periodMonthTo,
    periodYear,
  ]);

  const isInSelectedPeriod = useCallback(
    (rawDate?: string | null) => {
      const date = (rawDate || "").slice(0, 10);
      if (!date) return periodMode === "all";
      if (periodMode === "month") return date.slice(0, 7) === periodMonth;
      if (periodMode === "months") {
        const month = date.slice(0, 7);
        const from = periodMonthFrom || periodMonthTo || month;
        const to = periodMonthTo || from;
        const start = from <= to ? from : to;
        const end = from <= to ? to : from;
        return month >= start && month <= end;
      }
      if (periodMode === "dates") {
        const from = periodDateFrom || periodDateTo || date;
        const to = periodDateTo || from;
        const start = from <= to ? from : to;
        const end = from <= to ? to : from;
        return date >= start && date <= end;
      }
      if (periodMode === "year") return date.slice(0, 4) === periodYear;
      return true;
    },
    [
      periodDateFrom,
      periodDateTo,
      periodMode,
      periodMonth,
      periodMonthFrom,
      periodMonthTo,
      periodYear,
    ],
  );

  const ledgerInvoices = (selectedLedger?.invoices || []).filter((invoice) =>
    isInSelectedPeriod(invoice.invoice_date),
  );
  const ledgerTransfers = (selectedLedger?.transfers || []).filter((transfer) =>
    isInSelectedPeriod(transfer.confirmed_at || transfer.created_at),
  );

  const printCustomerStatement = useCallback(() => {
    if (!selectedLedger) return;
    const isInternalLedger = selectedLedger.ledger_type === "internal_receivable";
    const total = isInternalLedger
      ? ledgerTransfers.reduce(
          (sum, transfer) => sum + Number(transfer.amount || 0),
          0,
        )
      : ledgerInvoices.reduce(
          (sum, invoice) => sum + Number(invoice.total_amount || 0),
          0,
        );
    const paid = isInternalLedger
      ? 0
      : ledgerInvoices.reduce(
          (sum, invoice) => sum + Number(invoice.amount_paid || 0),
          0,
        );
    const open = isInternalLedger
      ? total
      : ledgerInvoices.reduce(
          (sum, invoice) => sum + Number(invoice.balance_due || 0),
          0,
        );
    const documentRows = isInternalLedger
      ? ledgerTransfers.map((transfer) => ({
          label: `${transfer.reference} · ${(transfer.confirmed_at || transfer.created_at || "").slice(0, 10)}`,
          value: `$${fmt(transfer.amount)}`,
        }))
      : ledgerInvoices.map((invoice) => ({
          label: `${invoice.serial_no} · ${invoice.invoice_date?.slice(0, 10) || "-"}`,
          value: `$${fmt(invoice.total_amount)} / Open $${fmt(invoice.balance_due)}`,
        }));

    printReport(
      {
        title: isInternalLedger
          ? "Internal AR Statement"
          : "Customer AR Statement",
        number: `AR-${selectedLedger.id}-${todayYmd()}`,
        date: todayYmd(),
        partyLabel: isInternalLedger ? "Counterparty" : "Customer",
        partyName: selectedLedger.name,
        departmentName: selectedLedger.department_name || "",
        status: periodLabel,
        meta: [
          { label: "Period", value: periodLabel },
          {
            label: isInternalLedger ? "Transfers" : "Invoices",
            value: String(documentRows.length),
          },
          { label: "Open Balance", value: `$${fmt(open)}` },
        ],
        reportGroups: [
          {
            title: "Statement Summary",
            rows: [
              { label: "Period", value: periodLabel },
              { label: "Documents", value: String(documentRows.length) },
              { label: "Total", value: `$${fmt(total)}` },
              !isInternalLedger
                ? { label: "Paid", value: `$${fmt(paid)}` }
                : null,
              { label: "Open", value: `$${fmt(open)}`, emphasis: true },
            ].filter(Boolean) as { label: string; value: string; emphasis?: boolean }[],
          },
          {
            title: isInternalLedger ? "Transfers" : "Invoices",
            rows: documentRows.length
              ? documentRows
              : [{ label: "No documents in selected period", value: "$0.00" }],
          },
        ],
        notes: `Printed from AR Ledger for ${periodLabel}.`,
        linkedDocuments: isInternalLedger
          ? []
          : ledgerInvoices.map((invoice) => creditInvoiceToPrintable(invoice)),
      },
      settings,
    );
  }, [ledgerInvoices, ledgerTransfers, periodLabel, selectedLedger, settings]);

  const agingBuckets = useMemo(() => {
    const base = ["Current", "1-30 Days", "31-60 Days", "61-90 Days", "90+ Days"].map(
      (label) => ({ label, amount: 0, count: 0 }),
    );
    invoices
      .filter((invoice) => Number(invoice.balance_due || 0) > 0)
      .forEach((invoice) => {
        const bucket = base.find((item) => item.label === agingBucket(invoice));
        if (bucket) {
          bucket.amount += Number(invoice.balance_due || 0);
          bucket.count += 1;
        }
      });
    return base;
  }, [invoices]);

  const payableEntries = journals.filter((entry) =>
    `${entry.debit_account} ${entry.credit_account}`.toLowerCase().includes("payable"),
  );

  const accountsPayable = payableEntries.reduce((sum, entry) => {
    const amount = Number(entry.amount || 0);
    const credit = entry.credit_account?.toLowerCase().includes("payable");
    const debit = entry.debit_account?.toLowerCase().includes("payable");
    return sum + (credit ? amount : debit ? -amount : 0);
  }, 0);

  const getSupplierPurchases = useCallback(
    (supplier: Supplier) => {
      const vendorName = supplier.name.trim().toLowerCase();
      return purchases.filter(
        (purchase) => purchase.supplier?.trim().toLowerCase() === vendorName,
      );
    },
    [purchases],
  );

  const getSupplierPayableEntries = useCallback(
    (supplier: Supplier) => {
      const vendorName = supplier.name.trim().toLowerCase();
      return payableEntries.filter((entry) =>
        `${entry.reference} ${entry.description} ${entry.debit_account} ${entry.credit_account}`
          .toLowerCase()
          .includes(vendorName),
      );
    },
    [payableEntries],
  );

  const supplierPayableBalance = useCallback(
    (supplier: Supplier) =>
      getSupplierPayableEntries(supplier).reduce((sum, entry) => {
        const amount = Number(entry.amount || 0);
        const credit = entry.credit_account?.toLowerCase().includes("payable");
        const debit = entry.debit_account?.toLowerCase().includes("payable");
        return sum + (credit ? amount : debit ? -amount : 0);
      }, 0),
    [getSupplierPayableEntries],
  );

  const printVendorReport = useCallback(
    (supplier: Supplier) => {
      const vendorPurchases = getSupplierPurchases(supplier);
      const vendorPayables = getSupplierPayableEntries(supplier);
      const totalPurchased = vendorPurchases.reduce(
        (sum, purchase) => sum + Number(purchase.total_amount || 0),
        0,
      );
      const totalPaid = vendorPurchases.reduce(
        (sum, purchase) => sum + Number(purchase.amount_paid || 0),
        0,
      );
      const openPayable = supplierPayableBalance(supplier);

      printReport(
        {
          title: "Vendor Ledger Statement",
          number: `VEN-${supplier.id}-${todayYmd()}`,
          date: todayYmd(),
          partyLabel: "Vendor",
          partyName: supplier.name,
          status: supplier.is_active ? "Active" : "Inactive",
          meta: [
            supplier.contact_person
              ? { label: "Contact Person", value: supplier.contact_person }
              : null,
            supplier.phone ? { label: "Phone", value: supplier.phone } : null,
            supplier.email ? { label: "Email", value: supplier.email } : null,
            supplier.updated_at
              ? { label: "Updated", value: supplier.updated_at.slice(0, 10) }
              : null,
          ].filter(Boolean) as { label: string; value: string }[],
          reportGroups: [
            {
              title: "Vendor Summary",
              rows: [
                { label: "Status", value: supplier.is_active ? "Active" : "Inactive" },
                { label: "Purchase Documents", value: String(vendorPurchases.length) },
                { label: "Payable Journal Lines", value: String(vendorPayables.length) },
                { label: "Total Purchased", value: `$${fmt(totalPurchased)}` },
                { label: "Amount Paid", value: `$${fmt(totalPaid)}` },
                { label: "Open Payable", value: `$${fmt(openPayable)}`, emphasis: true },
              ],
            },
            {
              title: "Purchase Documents",
              rows: vendorPurchases.length
                ? vendorPurchases.map((purchase) => ({
                    label: `${purchase.purchase_number} · ${purchase.created_at?.slice(0, 10) || "-"}`,
                    value: `$${fmt(purchase.total_amount)} / Paid $${fmt(purchase.amount_paid)}`,
                  }))
                : [{ label: "No purchase documents found", value: "$0.00" }],
            },
            {
              title: "Payable Ledger Lines",
              rows: vendorPayables.length
                ? vendorPayables.map((entry) => ({
                    label: `${entry.reference} · ${entry.entry_date?.slice(0, 10) || "-"}`,
                    value: `$${fmt(entry.amount)}`,
                  }))
                : [{ label: "No payable journal lines found", value: "$0.00" }],
            },
          ],
          notes: [supplier.address, supplier.notes].filter(Boolean).join("\n"),
        },
        settings,
      );
    },
    [
      getSupplierPayableEntries,
      getSupplierPurchases,
      settings,
      supplierPayableBalance,
    ],
  );

  const printInternalPayableTransfer = useCallback(
    (transfer: InternalTransferLedger) => {
      printReport(
        {
          title: "Internal Vendor Payable",
          number: transfer.reference,
          date: (transfer.confirmed_at || transfer.created_at || "").slice(0, 10),
          partyLabel: "Internal Vendor",
          partyName: transfer.from_department || "Sending department",
          secondaryPartyLabel: "Receiving Department",
          secondaryPartyName: transfer.to_department || "",
          status: transfer.status,
          meta: [
            { label: "Item", value: transfer.part_name || "Inventory transfer" },
            { label: "Quantity", value: String(transfer.quantity) },
            { label: "Unit Cost", value: `$${fmt(transfer.unit_cost)}` },
            { label: "Amount", value: `$${fmt(transfer.amount)}` },
          ],
          reportGroups: [
            {
              title: "Transfer Summary",
              rows: [
                { label: "Reference", value: transfer.reference },
                { label: "From", value: transfer.from_department || "Sender" },
                { label: "To", value: transfer.to_department || "Receiver" },
                { label: "Status", value: transfer.status },
                { label: "Payable Amount", value: `$${fmt(transfer.amount)}`, emphasis: true },
              ],
            },
          ],
          notes: "Internal department transfer recognized as vendor payable.",
        },
        settings,
      );
    },
    [settings],
  );

  const printInternalVendorLedger = useCallback(
    (ledger: InternalVendorLedger) => {
      printReport(
        {
          title: "Internal Vendor Ledger",
          number: `INT-VEN-${ledger.key}-${todayYmd()}`,
          date: todayYmd(),
          partyLabel: "Internal Vendor",
          partyName: ledger.name,
          secondaryPartyLabel: "Receiving Departments",
          secondaryPartyName: ledger.receivingDepartments.join(", "),
          status: `${ledger.transfers.length} transfers`,
          meta: [
            { label: "Transfers", value: String(ledger.transfers.length) },
            { label: "Latest Transfer", value: ledger.latestDate || "-" },
            { label: "Total Payable", value: `$${fmt(ledger.total)}` },
          ],
          reportGroups: [
            {
              title: "Ledger Summary",
              rows: [
                { label: "Internal Vendor", value: ledger.name },
                {
                  label: "Receiving Departments",
                  value: ledger.receivingDepartments.join(", ") || "-",
                },
                { label: "Transfer Count", value: String(ledger.transfers.length) },
                { label: "Total Payable", value: `$${fmt(ledger.total)}`, emphasis: true },
              ],
            },
            {
              title: "Transfers",
              rows: ledger.transfers.length
                ? ledger.transfers.map((transfer) => ({
                    label: `${transfer.reference} · ${(transfer.confirmed_at || transfer.created_at || "").slice(0, 10)}`,
                    value: `${transfer.part_name || "Inventory transfer"} · $${fmt(transfer.amount)}`,
                  }))
                : [{ label: "No transfers found", value: "$0.00" }],
            },
          ],
          notes: "Internal department transfers grouped as vendor payable ledger.",
        },
        settings,
      );
    },
    [settings],
  );

  const filteredSuppliers = suppliers.filter((supplier) =>
    `${supplier.name} ${supplier.phone || ""} ${supplier.email || ""} ${
      supplier.contact_person || ""
    }`
      .toLowerCase()
      .includes(vendorSearch.toLowerCase()),
  );

  const printVendorDirectory = useCallback(() => {
    printReport(
      {
        title: "Vendor Ledger Directory",
        number: `VENDORS-${todayYmd()}`,
        date: todayYmd(),
        status: `${filteredSuppliers.length} vendors`,
        reportGroups: [
          {
            title: "Vendor Records",
            rows: filteredSuppliers.length
              ? filteredSuppliers.map((supplier) => ({
                  label: supplier.name,
                  value: `${supplier.is_active ? "Active" : "Inactive"} · ${
                    supplier.phone || supplier.email || supplier.contact_person || "No contact"
                  }`,
                }))
              : [{ label: "No vendors found", value: "" }],
          },
          {
            title: "Summary",
            rows: [
              { label: "Active Vendors", value: String(filteredSuppliers.filter((supplier) => supplier.is_active).length) },
              { label: "Inactive Vendors", value: String(filteredSuppliers.filter((supplier) => !supplier.is_active).length) },
              { label: "Accounts Payable", value: `$${fmt(accountsPayable)}`, emphasis: true },
            ],
          },
        ],
        notes: "Printed from Vendor Ledgers.",
      },
      settings,
    );
  }, [accountsPayable, filteredSuppliers, settings]);

  const resetSupplierForm = () => {
    setShowSupplierForm(false);
    setSupplierForm({
      name: "",
      phone: "",
      email: "",
      address: "",
      contact_person: "",
      notes: "",
    });
  };

  const resetCustomerForm = () => {
    setShowCustomerForm(false);
    setEditingCustomerId(null);
    setCustomerForm({
      name: "",
      phone: "",
      email: "",
      address: "",
      credit_limit: "1000",
    });
  };

  const editCustomer = (customer: CustomerLedger) => {
    setEditingCustomerId(customer.id);
    setShowCustomerForm(true);
    setCustomerForm({
      name: customer.name || "",
      phone: customer.phone || "",
      email: customer.email || "",
      address: customer.address || "",
      credit_limit: String(customer.credit_limit || 1000),
    });
  };

  const saveSupplier = async () => {
    if (!supplierForm.name.trim()) {
      setMessage("Supplier name is required.");
      return;
    }
    setSaving(true);
    setMessage("");
    try {
      const res = await authFetch(`${API_BASE_URL}/api/suppliers`, {
        method: "POST",
        body: JSON.stringify(supplierForm),
      });
      const data = await readApiResponse(res);
      if (!res.ok) throw new Error(data.error || "Failed to save supplier");
      resetSupplierForm();
      await load();
      setMessage("Vendor ledger saved.");
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Failed to save supplier");
    } finally {
      setSaving(false);
    }
  };

  const saveCustomer = async () => {
    if (!customerForm.name.trim()) {
      setMessage("Customer name is required.");
      return;
    }
    setSaving(true);
    setMessage("");
    try {
      const res = await authFetch(
        editingCustomerId
          ? `${API_BASE_URL}/api/customers/${editingCustomerId}`
          : `${API_BASE_URL}/api/customers`,
        {
          method: editingCustomerId ? "PUT" : "POST",
          body: JSON.stringify({
            ...customerForm,
            credit_limit: Number(customerForm.credit_limit || 0),
            department_id: selectedDepartmentQuery || undefined,
          }),
        },
      );
      const data = await readApiResponse(res);
      if (!res.ok) throw new Error(data.error || "Failed to save customer");
      resetCustomerForm();
      await load();
      setSelectedCustomerId(data.id);
      setMessage("Customer ledger saved.");
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Failed to save customer");
    } finally {
      setSaving(false);
    }
  };

  const toggleCustomer = async (customer: CustomerLedger) => {
    const res = await authFetch(`${API_BASE_URL}/api/customers/${customer.id}`, {
      method: "PUT",
      body: JSON.stringify({ ...customer, is_active: !customer.is_active }),
    });
    if (res.ok) {
      await load();
      setMessage(customer.is_active ? "Customer blocked." : "Customer activated.");
    }
  };

  const resetJournalForm = () => {
    setShowJournalForm(false);
    setJournalForm({
      entry_date: todayYmd(),
      reference: "",
      description: "",
      debit_account_id: "",
      credit_account_id: "",
      amount: "",
      entry_type: "correction",
    });
  };

  const saveJournalEntry = async () => {
    if (!journalForm.debit_account_id || !journalForm.credit_account_id) {
      setMessage("Select both debit and credit accounts.");
      return;
    }
    if (journalForm.debit_account_id === journalForm.credit_account_id) {
      setMessage("Debit and credit accounts must be different.");
      return;
    }
    if (Number(journalForm.amount || 0) <= 0) {
      setMessage("Journal amount must be positive.");
      return;
    }
    if (isManagement && !selectedDepartmentQuery) {
      setMessage("Select a department filter before posting a manual journal entry.");
      return;
    }
    setSaving(true);
    setMessage("");
    try {
      const res = await authFetch(`${API_BASE_URL}/api/journal-entries`, {
        method: "POST",
        body: JSON.stringify({
          ...journalForm,
          amount: Number(journalForm.amount),
          debit_account_id: Number(journalForm.debit_account_id),
          credit_account_id: Number(journalForm.credit_account_id),
          department_id: selectedDepartmentQuery || undefined,
        }),
      });
      const data = await readApiResponse(res);
      if (!res.ok) throw new Error(data.error || "Failed to post journal entry");
      resetJournalForm();
      await load();
      setMessage("Journal entry posted.");
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "Failed to post journal entry");
    } finally {
      setSaving(false);
    }
  };

  const tabs = [
    { id: "ar" as Tab, label: "AR Ledger", sub: "Open invoices", icon: CreditCard },
    { id: "aging" as Tab, label: "Aging Analysis", sub: "ECL / IFRS 9", icon: BarChart3 },
    { id: "vendors" as Tab, label: "Vendor Ledgers", sub: "AP master", icon: Truck },
    { id: "cash" as Tab, label: "Cash Ledger", sub: "Daily cash flow", icon: DollarSign },
    { id: "controls" as Tab, label: "IFRS Controls", sub: "Double-entry log", icon: BookOpen },
  ];

  return (
    <div className="min-h-screen bg-slate-50 px-6 pb-24 pt-6 font-sans text-slate-900">
      <div className="mb-8 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h2 className="text-4xl font-extrabold tracking-tight text-slate-900">
            Ledgers
          </h2>
          <p className="mt-1 text-xs font-extrabold uppercase tracking-widest text-slate-400">
            XISAABAADKA HOOSE / IFRS 15 / IFRS 9 / IAS 1 COMPLIANT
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
          <button
            onClick={load}
            className="flex h-10 items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 text-xs font-extrabold text-slate-600 shadow-sm hover:border-blue-200 hover:text-blue-600"
          >
            <RefreshCw size={15} />
            Refresh
          </button>
        </div>
      </div>

      <div className="mb-10 flex w-fit max-w-full flex-wrap gap-2 rounded-xl border border-slate-200 bg-white p-2 shadow-sm">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          return (
            <button
              key={tab.id}
              onClick={() => setActiveTab(tab.id)}
              className={`flex min-w-[150px] items-center gap-3 rounded-lg px-4 py-3 text-left transition ${
                activeTab === tab.id
                  ? "bg-blue-600 text-white shadow-md"
                  : "text-slate-700 hover:bg-slate-50"
              }`}
            >
              <Icon size={17} />
              <span>
                <span className="block text-sm font-extrabold leading-tight">
                  {tab.label}
                </span>
                <span
                  className={`block text-[10px] font-extrabold uppercase tracking-wide ${
                    activeTab === tab.id ? "text-blue-100" : "text-slate-400"
                  }`}
                >
                  {tab.sub}
                </span>
              </span>
            </button>
          );
        })}
      </div>

      {loading && (
        <div className="rounded-xl border border-slate-200 bg-white py-20 text-center text-sm font-bold text-slate-400 shadow-sm">
          Loading ledgers...
        </div>
      )}

      {!loading && activeTab === "cash" && (
        <div className="space-y-7">
          <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-6">
            <StatCard
              label="Cash In"
              value={`$${fmt(cashLedger.summary.total_inflow)}`}
              sub="Cash sales + receipts"
              icon={ArrowUpRight}
              tone="green"
            />
            <StatCard
              label="Cash Out"
              value={`$${fmt(cashLedger.summary.total_outflow)}`}
              sub="Returns + expenses"
              icon={ArrowDownRight}
              tone="red"
            />
            <StatCard
              label="Net Cash Flow"
              value={`$${fmt(cashLedger.summary.net_flow)}`}
              sub={`${cashLedger.summary.transaction_count} cash movements`}
              icon={DollarSign}
              tone={cashLedger.summary.net_flow >= 0 ? "blue" : "red"}
            />
            <StatCard
              label="Cash Sales"
              value={`$${fmt(cashLedger.summary.cash_sales)}`}
              sub="Daily sales collected"
              icon={FileText}
              tone="blue"
            />
            <StatCard
              label="Credit Receipts"
              value={`$${fmt(cashLedger.summary.credit_receipts)}`}
              sub="AR collections"
              icon={CreditCard}
              tone="purple"
            />
            <StatCard
              label="Expenses / Outflows"
              value={`$${fmt(
                cashLedger.summary.expenses +
                  cashLedger.summary.purchases +
                  cashLedger.summary.cash_returns,
              )}`}
              sub="Expense cash movements"
              icon={ArrowDownRight}
              tone="red"
            />
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex flex-wrap items-end justify-between gap-4">
              <div>
                <p className="text-sm font-extrabold text-slate-900">
                  Cash flow ledger by day
                </p>
                <p className="text-[11px] font-bold uppercase tracking-wide text-slate-400">
                  Cash sales, credit receipts, returns, purchases, and expense outflows
                </p>
              </div>
              <div className="flex flex-wrap items-end gap-3">
                {departmentFilter.enabled && (
                  <DepartmentFilter
                    departments={departmentFilter.departments}
                    value={departmentFilter.value}
                    onChange={departmentFilter.setValue}
                    allLabel="All Departments"
                    compact
                  />
                )}
                <label className="space-y-1">
                  <span className="block text-[10px] font-extrabold uppercase text-slate-400">
                    From
                  </span>
                  <input
                    type="date"
                    value={cashFrom}
                    onChange={(event) => setCashFrom(event.target.value)}
                    className="h-10 rounded-lg border border-slate-200 px-3 text-xs font-bold text-slate-600 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                  />
                </label>
                <label className="space-y-1">
                  <span className="block text-[10px] font-extrabold uppercase text-slate-400">
                    To
                  </span>
                  <input
                    type="date"
                    value={cashTo}
                    onChange={(event) => setCashTo(event.target.value)}
                    className="h-10 rounded-lg border border-slate-200 px-3 text-xs font-bold text-slate-600 outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                  />
                </label>
                <button
                  onClick={() => {
                    setCashFrom("");
                    setCashTo("");
                  }}
                  className="h-10 rounded-lg border border-slate-200 bg-white px-4 text-xs font-extrabold text-slate-500 hover:text-blue-600"
                >
                  All Dates
                </button>
              </div>
            </div>

            <div className="mt-4 flex flex-wrap gap-2">
              {cashLedger.cash_accounts.map((account) => (
                <span
                  key={account}
                  className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-[10px] font-extrabold uppercase text-slate-500"
                >
                  {account}
                </span>
              ))}
            </div>
          </div>

          {cashLedger.days.length === 0 && (
            <div className="rounded-xl border border-slate-200 bg-white py-16 text-center text-sm font-bold text-slate-400 shadow-sm">
              No cash ledger movements found for this period.
            </div>
          )}

          <div className="space-y-5">
            {cashLedger.days.map((day) => (
              <div
                key={day.date}
                className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm"
              >
                <div className="border-b border-slate-100 bg-slate-50 px-5 py-4">
                  <div className="flex flex-wrap items-center justify-between gap-4">
                    <div>
                      <p className="text-lg font-extrabold text-slate-900">
                        {day.date}
                      </p>
                      <p className="text-[11px] font-bold uppercase tracking-wide text-slate-400">
                        {day.transactions.length} cash movement
                        {day.transactions.length !== 1 ? "s" : ""}
                      </p>
                    </div>
                    <div className="grid min-w-[360px] grid-cols-3 gap-3 text-right">
                      <div>
                        <p className="text-[10px] font-extrabold uppercase text-slate-400">
                          In
                        </p>
                        <p className="font-mono text-sm font-extrabold text-emerald-600">
                          ${fmt(day.total_inflow)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] font-extrabold uppercase text-slate-400">
                          Out
                        </p>
                        <p className="font-mono text-sm font-extrabold text-red-600">
                          ${fmt(day.total_outflow)}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] font-extrabold uppercase text-slate-400">
                          Net
                        </p>
                        <p
                          className={`font-mono text-sm font-extrabold ${
                            day.net_flow >= 0 ? "text-blue-600" : "text-red-600"
                          }`}
                        >
                          ${fmt(day.net_flow)}
                        </p>
                      </div>
                    </div>
                  </div>

                  <div className="mt-4 grid gap-2 md:grid-cols-2 xl:grid-cols-4">
                    {day.sections.map((section) => (
                      <div
                        key={section.key}
                        className={`rounded-lg border px-3 py-2 ${cashSectionStyle(
                          section.key,
                          section.direction,
                        )}`}
                      >
                        <p className="text-[10px] font-extrabold uppercase">
                          {section.label}
                        </p>
                        <div className="mt-1 flex items-center justify-between gap-3">
                          <span className="text-[10px] font-bold opacity-75">
                            {section.count} item{section.count !== 1 ? "s" : ""}
                          </span>
                          <span className="font-mono text-sm font-extrabold">
                            ${fmt(section.total)}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                <div className="overflow-auto">
                  <table className="w-full min-w-[920px] text-left">
                    <thead className="border-b border-slate-200 bg-white">
                      <tr>
                        <th className="px-5 py-3 text-[10px] font-extrabold uppercase text-slate-400">
                          Reference
                        </th>
                        <th className="px-5 py-3 text-[10px] font-extrabold uppercase text-slate-400">
                          Section
                        </th>
                        {isManagement && (
                          <th className="px-5 py-3 text-[10px] font-extrabold uppercase text-slate-400">
                            Department
                          </th>
                        )}
                        <th className="px-5 py-3 text-[10px] font-extrabold uppercase text-slate-400">
                          Description
                        </th>
                        <th className="px-5 py-3 text-[10px] font-extrabold uppercase text-slate-400">
                          Account
                        </th>
                        <th className="px-5 py-3 text-right text-[10px] font-extrabold uppercase text-slate-400">
                          Cash In
                        </th>
                        <th className="px-5 py-3 text-right text-[10px] font-extrabold uppercase text-slate-400">
                          Cash Out
                        </th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {day.transactions.map((transaction) => {
                        const transactionKey = `${transaction.date}-${transaction.reference}-${transaction.section}-${transaction.cash_account}`;
                        const expanded = expandedCashKey === transactionKey;
                        return (
                          <Fragment key={transactionKey}>
                            <tr
                              onClick={() =>
                                setExpandedCashKey(expanded ? null : transactionKey)
                              }
                              className="cursor-pointer hover:bg-blue-50/30"
                            >
                          <td className="px-5 py-3">
                            <p className="font-mono text-xs font-extrabold text-slate-900">
                              {transaction.reference}
                            </p>
                            <p className="text-[10px] font-bold uppercase text-slate-400">
                              {transaction.entry_type || transaction.module}
                            </p>
                          </td>
                          <td className="px-5 py-3">
                            <span
                              className={`rounded-full border px-3 py-1 text-[10px] font-extrabold uppercase ${cashSectionStyle(
                                transaction.section,
                                transaction.direction,
                              )}`}
                            >
                              {transaction.section_label}
                            </span>
                          </td>
                          {isManagement && (
                            <td className="px-5 py-3">
                              <DepartmentBadge
                                name={transaction.department_name}
                                type={transaction.department_type}
                              />
                            </td>
                          )}
                          <td className="px-5 py-3 text-xs font-semibold text-slate-600">
                            {transaction.description}
                          </td>
                          <td className="px-5 py-3 text-xs font-bold text-slate-500">
                            {transaction.cash_account}
                          </td>
                          <td className="px-5 py-3 text-right font-mono text-sm font-extrabold text-emerald-600">
                            {transaction.direction === "inflow"
                              ? `$${fmt(transaction.amount)}`
                              : "-"}
                          </td>
                          <td className="px-5 py-3 text-right font-mono text-sm font-extrabold text-red-600">
                            {transaction.direction === "outflow"
                              ? `$${fmt(transaction.amount)}`
                              : "-"}
                          </td>
                            </tr>
                            {expanded && (
                              <tr>
                                <td
                                  colSpan={isManagement ? 7 : 6}
                                  className="bg-slate-50 px-5 py-4"
                                >
                                  <div className="grid gap-3 text-xs md:grid-cols-4">
                                    <div>
                                      <p className="text-[10px] font-bold uppercase text-slate-400">
                                        Reference
                                      </p>
                                      <p className="font-mono font-extrabold text-slate-800">
                                        {transaction.reference}
                                      </p>
                                    </div>
                                    <div>
                                      <p className="text-[10px] font-bold uppercase text-slate-400">
                                        Module
                                      </p>
                                      <p className="font-extrabold text-slate-800">
                                        {transaction.module || "-"}
                                      </p>
                                    </div>
                                    <div>
                                      <p className="text-[10px] font-bold uppercase text-slate-400">
                                        Type
                                      </p>
                                      <p className="font-extrabold text-slate-800">
                                        {transaction.entry_type || "-"}
                                      </p>
                                    </div>
                                    <div>
                                      <p className="text-[10px] font-bold uppercase text-slate-400">
                                        Journal IDs
                                      </p>
                                      <p className="font-mono font-extrabold text-slate-800">
                                        {transaction.journal_ids?.length
                                          ? transaction.journal_ids.join(", ")
                                          : "-"}
                                      </p>
                                    </div>
                                  </div>
                                  <p className="mt-3 text-xs font-semibold text-slate-600">
                                    {transaction.description}
                                  </p>
                                </td>
                              </tr>
                            )}
                          </Fragment>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {!loading && activeTab === "ar" && (
        <div className="space-y-8">
          <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-5">
            <StatCard
              label="Total AR Balance"
              value={`$${fmt(arOpen)}`}
              sub="All open invoices"
              icon={CreditCard}
            />
            <StatCard
              label="Total Overdue"
              value={`$${fmt(arOverdue)}`}
              sub="Past due date"
              icon={AlertTriangle}
              tone="red"
            />
            <StatCard
              label="Active Customers"
              value={String(customerLedgers.filter((ledger) => ledger.is_active).length)}
              sub="Allowed for credit sales"
              icon={UsersRound}
              tone="slate"
            />
            <StatCard
              label="This Month"
              value={`$${fmt(thisMonth)}`}
              sub="Net invoiced this month"
              icon={FileText}
              tone="slate"
            />
            <StatCard
              label="Written Off"
              value={`$${fmt(writtenOff)}`}
              sub="Bad debt"
              icon={XCircle}
              tone="purple"
            />
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="mb-5 flex flex-wrap items-center justify-between gap-4">
              <div>
                <p className="text-sm font-extrabold text-slate-900">
                  Customer Ledger Management
                </p>
                <p className="text-[11px] font-bold uppercase tracking-wide text-slate-400">
                  Search customers, select one, then review all invoices by month or year
                </p>
              </div>
              <button
                onClick={() => {
                  setShowCustomerForm(true);
                  setEditingCustomerId(null);
                }}
                className="flex h-10 items-center gap-2 rounded-lg bg-blue-600 px-4 text-sm font-extrabold text-white hover:bg-blue-700"
              >
                <Plus size={15} />
                Add Customer
              </button>
            </div>

            {message && (
              <p className="mb-4 rounded-lg bg-slate-50 px-4 py-3 text-xs font-extrabold text-slate-600">
                {message}
              </p>
            )}

            {showCustomerForm && (
              <div className="mb-5 rounded-xl border border-slate-200 bg-slate-50 p-5">
                <div className="mb-4 flex items-center justify-between gap-3">
                  <div>
                    <p className="text-sm font-extrabold text-slate-900">
                      {editingCustomerId ? "Edit Customer" : "Add Customer"}
                    </p>
                    <p className="text-[11px] font-bold uppercase tracking-wide text-slate-400">
                      Customer master record for AR ledger
                    </p>
                  </div>
                  <button
                    onClick={resetCustomerForm}
                    className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-extrabold text-slate-500 hover:text-red-600"
                  >
                    Cancel
                  </button>
                </div>
                <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-5">
                  <input value={customerForm.name} onChange={(event) => setCustomerForm((form) => ({ ...form, name: event.target.value }))} placeholder="Customer name" className="h-11 rounded-lg border border-slate-200 px-3 text-sm font-semibold outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 xl:col-span-2" />
                  <input value={customerForm.phone} onChange={(event) => setCustomerForm((form) => ({ ...form, phone: event.target.value }))} placeholder="Phone" className="h-11 rounded-lg border border-slate-200 px-3 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100" />
                  <input value={customerForm.email} onChange={(event) => setCustomerForm((form) => ({ ...form, email: event.target.value }))} placeholder="Email" className="h-11 rounded-lg border border-slate-200 px-3 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100" />
                  <input type="number" value={customerForm.credit_limit} onChange={(event) => setCustomerForm((form) => ({ ...form, credit_limit: event.target.value }))} placeholder="Credit limit" className="h-11 rounded-lg border border-slate-200 px-3 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100" />
                  <textarea value={customerForm.address} onChange={(event) => setCustomerForm((form) => ({ ...form, address: event.target.value }))} placeholder="Address" rows={2} className="resize-none rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 md:col-span-2 xl:col-span-5" />
                </div>
                <button
                  onClick={saveCustomer}
                  disabled={!canManageUsers || saving}
                  className="mt-4 flex h-10 items-center gap-2 rounded-lg bg-blue-600 px-4 text-sm font-extrabold text-white hover:bg-blue-700 disabled:opacity-50"
                >
                  {saving ? <RefreshCw size={15} className="animate-spin" /> : <Save size={15} />}
                  Save Customer
                </button>
              </div>
            )}

            <div className="mb-5 flex flex-wrap items-center gap-3">
              <SearchBox
                value={customerSearch}
                onChange={setCustomerSearch}
                placeholder="Search customer by name, phone, email, or address..."
                className="w-full max-w-xl"
              />
              <div className="flex rounded-lg border border-slate-200 bg-slate-50 p-1">
                {(["active", "all", "blocked"] as const).map((status) => (
                  <button
                    key={status}
                    onClick={() => setCustomerStatusFilter(status)}
                    className={`h-9 rounded-md px-3 text-xs font-extrabold uppercase ${
                      customerStatusFilter === status
                        ? "bg-blue-600 text-white shadow-sm"
                        : "text-slate-500 hover:bg-white"
                    }`}
                  >
                    {status}
                  </button>
                ))}
              </div>
              {departmentFilter.enabled && (
                <DepartmentFilter
                  departments={departmentFilter.departments}
                  value={departmentFilter.value}
                  onChange={departmentFilter.setValue}
                  allLabel="All Departments"
                  compact
                  className="shadow-none"
                />
              )}
            </div>

            <div className="grid gap-6 xl:grid-cols-[420px_minmax(0,1fr)]">
              <div className="max-h-[620px] overflow-y-auto rounded-xl border border-slate-100">
                {filteredCustomers.length === 0 && (
                  <div className="p-8 text-center text-sm font-bold text-slate-400">
                    No customer found.
                  </div>
                )}
                {filteredCustomers.map((ledger) => (
                  <div
                    key={ledger.id}
                    className={`border-b border-slate-100 p-4 last:border-b-0 ${
                      selectedCustomerId === ledger.id ? "bg-blue-50" : "bg-white"
                    } ${!ledger.is_active ? "opacity-70" : ""}`}
                  >
                    <button
                      onClick={() => setSelectedCustomerId(ledger.id)}
                      className="block w-full text-left"
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className="text-sm font-extrabold text-slate-900">
                            {ledger.name}
                          </p>
                          <p className="mt-1 text-[11px] font-bold text-slate-400">
                            {ledger.ledger_type === "internal_receivable"
                              ? `${ledger.owner_department_name || "Internal"} / ${ledger.count} transfers`
                              : `${ledger.phone || ledger.email || "No contact"} / ${ledger.count} invoices`}
                          </p>
                          {ledger.ledger_type === "internal_receivable" && (
                            <span className="mt-2 inline-flex rounded-full bg-emerald-50 px-2.5 py-1 text-[10px] font-extrabold uppercase text-emerald-700 ring-1 ring-emerald-100">
                              Internal AR
                            </span>
                          )}
                          {isManagement && (
                            <div className="mt-2">
                              <DepartmentBadge
                                name={ledger.department_name}
                                type={ledger.department_type}
                                compact
                              />
                            </div>
                          )}
                        </div>
                        <p className="font-mono text-sm font-extrabold text-blue-600">
                          ${fmt(ledger.open)}
                        </p>
                      </div>
                    </button>
                    {ledger.ledger_type !== "internal_receivable" && (
                      <div className="mt-3 flex justify-end">
                        <button
                          onClick={() => editCustomer(ledger)}
                          disabled={!canManageUsers}
                          className="rounded-lg border border-slate-200 px-3 py-1.5 text-[10px] font-extrabold text-slate-600 hover:border-blue-200 hover:text-blue-600 disabled:opacity-50"
                        >
                          Edit
                        </button>
                      </div>
                    )}
                  </div>
                ))}
              </div>

              {!selectedLedger ? (
                <div className="flex min-h-[460px] flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 bg-slate-50/70 text-center">
                  <UserRound size={52} className="mb-4 text-slate-300" />
                  <p className="text-lg font-extrabold text-slate-400">
                    Select a customer to view their invoices
                  </p>
                  <p className="mt-2 text-sm font-medium text-slate-300">
                    The filtered search list is on the left
                  </p>
                </div>
              ) : (
                <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                  <div className="border-b border-slate-100 bg-slate-50 px-5 py-4">
                    <div className="flex flex-wrap items-center justify-between gap-4">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <p className="text-lg font-extrabold text-slate-900">
                            {selectedLedger.name}
                          </p>
                          {isManagement && (
                            <DepartmentBadge
                              name={selectedLedger.department_name}
                              type={selectedLedger.department_type}
                            />
                          )}
                        </div>
                        <p className="text-[11px] font-bold uppercase tracking-wide text-slate-400">
                          {selectedLedger.ledger_type === "internal_receivable"
                            ? "Internal department receivable ledger"
                            : "Customer statement / IFRS 9 receivable ledger"}
                        </p>
                      </div>
                      <div className="flex flex-col items-end gap-2">
                        <div className="flex flex-wrap items-center justify-end gap-2">
                          {selectedLedger.ledger_type !== "internal_receivable" && (
                            <button
                              onClick={() => toggleCustomer(selectedLedger)}
                              disabled={!canManageUsers}
                              className={`h-9 rounded-lg px-4 text-xs font-extrabold uppercase disabled:opacity-50 ${
                                selectedLedger.is_active
                                  ? "bg-green-100 text-green-700 ring-1 ring-green-200"
                                  : "bg-slate-100 text-slate-500 ring-1 ring-slate-200"
                              }`}
                            >
                              {selectedLedger.is_active ? "Active" : "Blocked"}
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={printCustomerStatement}
                            className="flex h-9 items-center gap-2 rounded-lg bg-slate-900 px-3 text-xs font-extrabold uppercase text-white hover:bg-slate-700"
                          >
                            <Printer size={14} />
                            Print Statement
                          </button>
                          {(
                            [
                              ["all", "All"],
                              ["month", "Month"],
                              ["months", "Months"],
                              ["dates", "Dates"],
                              ["year", "Year"],
                            ] as const
                          ).map(([mode, label]) => (
                            <button
                              key={mode}
                              onClick={() => setPeriodMode(mode)}
                              className={`h-9 rounded-lg px-3 text-xs font-extrabold uppercase ${
                                periodMode === mode
                                  ? "bg-blue-600 text-white"
                                  : "bg-white text-slate-500 ring-1 ring-slate-200"
                              }`}
                            >
                              {label}
                            </button>
                          ))}
                        </div>
                        {periodMode !== "all" && (
                          <div className="flex flex-wrap items-center justify-end gap-2">
                            {periodMode === "month" && (
                              <>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setPeriodMonth((value) =>
                                      shiftMonthValue(value, -1),
                                    )
                                  }
                                  className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:text-blue-600"
                                  title="Previous month"
                                >
                                  <ChevronRight size={15} className="rotate-180" />
                                </button>
                                <input
                                  type="month"
                                  value={periodMonth}
                                  onChange={(event) =>
                                    setPeriodMonth(event.target.value)
                                  }
                                  className="h-9 rounded-lg border border-slate-200 px-3 text-xs font-bold outline-none focus:border-blue-500"
                                />
                                <button
                                  type="button"
                                  onClick={() =>
                                    setPeriodMonth((value) =>
                                      shiftMonthValue(value, 1),
                                    )
                                  }
                                  className="flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-500 hover:text-blue-600"
                                  title="Next month"
                                >
                                  <ChevronRight size={15} />
                                </button>
                              </>
                            )}
                            {periodMode === "months" && (
                              <>
                                <input
                                  type="month"
                                  value={periodMonthFrom}
                                  onChange={(event) =>
                                    setPeriodMonthFrom(event.target.value)
                                  }
                                  className="h-9 rounded-lg border border-slate-200 px-3 text-xs font-bold outline-none focus:border-blue-500"
                                  title="From month"
                                />
                                <span className="text-[10px] font-extrabold uppercase text-slate-400">
                                  to
                                </span>
                                <input
                                  type="month"
                                  value={periodMonthTo}
                                  onChange={(event) =>
                                    setPeriodMonthTo(event.target.value)
                                  }
                                  className="h-9 rounded-lg border border-slate-200 px-3 text-xs font-bold outline-none focus:border-blue-500"
                                  title="To month"
                                />
                              </>
                            )}
                            {periodMode === "dates" && (
                              <>
                                <input
                                  type="date"
                                  value={periodDateFrom}
                                  onChange={(event) =>
                                    setPeriodDateFrom(event.target.value)
                                  }
                                  className="h-9 rounded-lg border border-slate-200 px-3 text-xs font-bold outline-none focus:border-blue-500"
                                  title="From date"
                                />
                                <span className="text-[10px] font-extrabold uppercase text-slate-400">
                                  to
                                </span>
                                <input
                                  type="date"
                                  value={periodDateTo}
                                  onChange={(event) =>
                                    setPeriodDateTo(event.target.value)
                                  }
                                  className="h-9 rounded-lg border border-slate-200 px-3 text-xs font-bold outline-none focus:border-blue-500"
                                  title="To date"
                                />
                              </>
                            )}
                            {periodMode === "year" && (
                              <input
                                type="number"
                                value={periodYear}
                                onChange={(event) =>
                                  setPeriodYear(event.target.value)
                                }
                                className="h-9 w-24 rounded-lg border border-slate-200 px-3 text-xs font-bold outline-none focus:border-blue-500"
                              />
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                    <div className="mt-4 grid grid-cols-3 gap-3 text-right">
                      <div>
                        <p className="text-[10px] font-bold uppercase text-slate-400">
                          {selectedLedger.ledger_type === "internal_receivable"
                            ? "Transfers"
                            : "Invoices"}
                        </p>
                        <p className="font-mono text-sm font-extrabold">
                          {selectedLedger.ledger_type === "internal_receivable"
                            ? ledgerTransfers.length
                            : ledgerInvoices.length}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] font-bold uppercase text-slate-400">
                          Total
                        </p>
                        <p className="font-mono text-sm font-extrabold">
                          $
                          {fmt(
                            selectedLedger.ledger_type === "internal_receivable"
                              ? ledgerTransfers.reduce(
                                  (sum, transfer) =>
                                    sum + Number(transfer.amount || 0),
                                  0,
                                )
                              : ledgerInvoices.reduce(
                                  (sum, inv) =>
                                    sum + Number(inv.total_amount || 0),
                                  0,
                                ),
                          )}
                        </p>
                      </div>
                      <div>
                        <p className="text-[10px] font-bold uppercase text-slate-400">
                          Open
                        </p>
                        <p className="font-mono text-sm font-extrabold text-blue-600">
                          $
                          {fmt(
                            selectedLedger.ledger_type === "internal_receivable"
                              ? ledgerTransfers.reduce(
                                  (sum, transfer) =>
                                    sum + Number(transfer.amount || 0),
                                  0,
                                )
                              : ledgerInvoices.reduce(
                                  (sum, inv) =>
                                    sum + Number(inv.balance_due || 0),
                                  0,
                                ),
                          )}
                        </p>
                      </div>
                    </div>
                  </div>
                  <div className="max-h-[520px] overflow-auto">
                    {selectedLedger.ledger_type === "internal_receivable" ? (
                      <table className="w-full min-w-[760px] text-left">
                        <thead className="sticky top-0 border-b border-slate-200 bg-white">
                          <tr>
                            <th className="px-5 py-3 text-[10px] font-extrabold uppercase text-slate-400">
                              Transfer
                            </th>
                            <th className="px-5 py-3 text-[10px] font-extrabold uppercase text-slate-400">
                              Departments
                            </th>
                            <th className="px-5 py-3 text-[10px] font-extrabold uppercase text-slate-400">
                              Inventory
                            </th>
                            <th className="px-5 py-3 text-right text-[10px] font-extrabold uppercase text-slate-400">
                              Amount
                            </th>
                            <th className="px-5 py-3 text-right text-[10px] font-extrabold uppercase text-slate-400">
                              Status
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {ledgerTransfers.map((transfer) => (
                            <tr key={transfer.id} className="hover:bg-blue-50/30">
                              <td className="px-5 py-3">
                                <p className="font-mono text-sm font-extrabold text-slate-900">
                                  {transfer.reference}
                                </p>
                                <p className="text-[10px] font-bold uppercase text-slate-400">
                                  {(transfer.confirmed_at || transfer.created_at || "").slice(0, 10)}
                                </p>
                              </td>
                              <td className="px-5 py-3 text-xs font-semibold text-slate-600">
                                <p>{transfer.from_department || "Sender"}</p>
                                <p className="text-slate-400">
                                  To {transfer.to_department || "Receiver"}
                                </p>
                              </td>
                              <td className="px-5 py-3 text-xs font-semibold text-slate-600">
                                <p>{transfer.part_name || "Inventory transfer"}</p>
                                <p className="font-mono text-slate-400">
                                  {Number(transfer.quantity).toFixed(2)} @ $
                                  {fmt(Number(transfer.unit_cost))}
                                </p>
                              </td>
                              <td className="px-5 py-3 text-right font-mono text-sm font-extrabold text-blue-600">
                                ${fmt(Number(transfer.amount))}
                              </td>
                              <td className="px-5 py-3 text-right">
                                <span className="rounded-full bg-emerald-100 px-3 py-1.5 text-[10px] font-extrabold uppercase text-emerald-700">
                                  {transfer.status}
                                </span>
                              </td>
                            </tr>
                          ))}
                          {ledgerTransfers.length === 0 && (
                            <tr>
                              <td colSpan={5} className="px-5 py-12 text-center text-sm font-bold text-slate-400">
                                No internal receivable transfers found for this period.
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    ) : (
                      <table className="w-full min-w-[760px] text-left">
                        <thead className="sticky top-0 border-b border-slate-200 bg-white">
                          <tr>
                            <th className="px-5 py-3 text-[10px] font-extrabold uppercase text-slate-400">
                              Invoice
                            </th>
                            <th className="px-5 py-3 text-[10px] font-extrabold uppercase text-slate-400">
                              Dates
                            </th>
                            {isManagement && (
                              <th className="px-5 py-3 text-[10px] font-extrabold uppercase text-slate-400">
                                Department
                              </th>
                            )}
                            <th className="px-5 py-3 text-[10px] font-extrabold uppercase text-slate-400">
                              Aging
                            </th>
                            <th className="px-5 py-3 text-right text-[10px] font-extrabold uppercase text-slate-400">
                              Amount
                            </th>
                            <th className="px-5 py-3 text-right text-[10px] font-extrabold uppercase text-slate-400">
                              Paid
                            </th>
                            <th className="px-5 py-3 text-right text-[10px] font-extrabold uppercase text-slate-400">
                              Balance
                            </th>
                            <th className="px-5 py-3 text-right text-[10px] font-extrabold uppercase text-slate-400">
                              Print
                            </th>
                          </tr>
                        </thead>
                        <tbody className="divide-y divide-slate-100">
                          {ledgerInvoices.map((invoice) => {
                            const expanded =
                              expandedLedgerInvoiceId === invoice.id;
                            return (
                              <Fragment key={invoice.id}>
                                <tr
                                  onClick={() =>
                                    setExpandedLedgerInvoiceId(
                                      expanded ? null : invoice.id,
                                    )
                                  }
                                  className="cursor-pointer hover:bg-blue-50/30"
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
                                    <p className="font-mono text-sm font-extrabold text-slate-900">
                                      {invoice.serial_no}
                                    </p>
                                    <p className="text-[10px] font-bold uppercase text-slate-400">
                                      {invoice.status}
                                    </p>
                                  </div>
                                </div>
                              </td>
                              <td className="px-5 py-3 text-xs font-semibold text-slate-500">
                                <p>{invoice.invoice_date?.slice(0, 10)}</p>
                                <p className="text-slate-400">Due {invoice.due_date?.slice(0, 10) || "-"}</p>
                              </td>
                              {isManagement && (
                                <td className="px-5 py-3">
                                  <DepartmentBadge
                                    name={invoice.department_name}
                                    type={invoice.department_type}
                                    compact
                                  />
                                </td>
                              )}
                              <td className="px-5 py-3">
                                <span
                                  className={`rounded-full px-3 py-1 text-[10px] font-extrabold uppercase ${
                                    daysLate(invoice.due_date) > 0
                                      ? "bg-red-50 text-red-600"
                                      : "bg-green-50 text-green-700"
                                  }`}
                                >
                                  {agingBucket(invoice)}
                                </span>
                              </td>
                              <td className="px-5 py-3 text-right font-mono text-sm">
                                ${fmt(invoice.total_amount)}
                              </td>
                              <td className="px-5 py-3 text-right font-mono text-sm">
                                ${fmt(invoice.amount_paid)}
                              </td>
                              <td className="px-5 py-3 text-right font-mono text-sm font-extrabold text-blue-600">
                                ${fmt(invoice.balance_due)}
                              </td>
                              <td
                                className="px-5 py-3 text-right"
                                onClick={(event) => event.stopPropagation()}
                              >
                                <button
                                  type="button"
                                  onClick={() =>
                                    printCreditSaleInvoice(invoice, settings)
                                  }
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
                                      colSpan={isManagement ? 8 : 7}
                                      className="bg-slate-50 px-5 py-4"
                                    >
                                      <InvoiceItemsBreakdown invoice={invoice} />
                                    </td>
                                  </tr>
                                )}
                              </Fragment>
                            );
                          })}
                          {ledgerInvoices.length === 0 && (
                            <tr>
                              <td colSpan={isManagement ? 8 : 7} className="px-5 py-12 text-center text-sm font-bold text-slate-400">
                                No invoices found for this period.
                              </td>
                            </tr>
                          )}
                        </tbody>
                      </table>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {!loading && activeTab === "aging" && (
        <div className="space-y-6">
          <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-5">
            {agingBuckets.map((bucket, index) => (
              <StatCard
                key={bucket.label}
                label={bucket.label}
                value={`$${fmt(bucket.amount)}`}
                sub={`${bucket.count} open invoices`}
                icon={BarChart3}
                tone={index === 0 ? "green" : index > 2 ? "red" : "blue"}
              />
            ))}
          </div>
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
            <div className="border-b border-slate-100 px-5 py-4">
              <p className="text-sm font-extrabold text-slate-900">
                Expected credit loss review base
              </p>
              <p className="text-[11px] font-bold uppercase tracking-wide text-slate-400">
                IFRS 9 aging schedule by customer invoice
              </p>
            </div>
            <table className="w-full min-w-[820px] text-left">
              <thead className="border-b border-slate-200 bg-slate-50">
                <tr>
                  <th className="px-5 py-3 text-[10px] font-extrabold uppercase text-slate-400">Customer</th>
                  <th className="px-5 py-3 text-[10px] font-extrabold uppercase text-slate-400">Invoice</th>
                  <th className="px-5 py-3 text-[10px] font-extrabold uppercase text-slate-400">Bucket</th>
                  <th className="px-5 py-3 text-right text-[10px] font-extrabold uppercase text-slate-400">Open Balance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {invoices
                  .filter((invoice) => Number(invoice.balance_due || 0) > 0)
                  .map((invoice) => {
                    const expanded = expandedLedgerInvoiceId === invoice.id;
                    return (
                      <Fragment key={invoice.id}>
                        <tr
                          onClick={() =>
                            setExpandedLedgerInvoiceId(
                              expanded ? null : invoice.id,
                            )
                          }
                          className={`cursor-pointer hover:bg-blue-50/30 ${
                            expanded ? "bg-blue-50/20" : ""
                          }`}
                        >
                          <td className="px-5 py-3 text-sm font-bold text-slate-800">
                            <div className="flex items-start gap-2">
                              <ChevronRight
                                size={14}
                                className={`mt-0.5 text-slate-400 transition-transform ${
                                  expanded ? "rotate-90 text-blue-500" : ""
                                }`}
                              />
                              <span>{invoice.customer_name}</span>
                            </div>
                          </td>
                          <td className="px-5 py-3 font-mono text-sm font-bold text-slate-700">
                            {invoice.serial_no}
                          </td>
                          <td className="px-5 py-3 text-xs font-bold text-slate-500">
                            {agingBucket(invoice)}
                          </td>
                          <td className="px-5 py-3 text-right font-mono text-sm font-extrabold text-blue-600">
                            ${fmt(invoice.balance_due)}
                          </td>
                        </tr>
                        {expanded && (
                          <tr>
                            <td colSpan={4} className="bg-slate-50 px-5 py-4">
                              <InvoiceItemsBreakdown invoice={invoice} />
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {!loading && activeTab === "vendors" && (
        <div className="space-y-7">
          <div className="grid gap-5 md:grid-cols-2 xl:grid-cols-4">
            <StatCard
              label="Accounts Payable"
              value={`$${fmt(accountsPayable)}`}
              sub="Control balance"
              icon={Landmark}
              tone="blue"
            />
            <StatCard
              label="Active Vendors"
              value={String(suppliers.filter((supplier) => supplier.is_active).length)}
              sub="Approved for purchases"
              icon={Truck}
              tone="green"
            />
            <StatCard
              label="Vendor Records"
              value={String(suppliers.length)}
              sub="Master data accounts"
              icon={UsersRound}
              tone="slate"
            />
            <StatCard
              label="Inactive Vendors"
              value={String(suppliers.filter((supplier) => !supplier.is_active).length)}
              sub="Blocked or archived"
              icon={XCircle}
              tone="purple"
            />
          </div>

          <div className="space-y-5">
            <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="mb-5 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-extrabold text-slate-900">
                    Vendor Ledger Management
                  </p>
                  <p className="text-[11px] font-bold uppercase tracking-wide text-slate-400">
                    Search AP supplier master records
                  </p>
                </div>
                <div className="flex w-full flex-wrap items-center gap-3 md:w-auto">
                  <SearchBox
                    value={vendorSearch}
                    onChange={setVendorSearch}
                    placeholder="Search vendor..."
                    className="w-full md:w-[330px]"
                  />
                  <button
                    onClick={() => setShowSupplierForm(true)}
                    className="flex h-10 items-center gap-2 rounded-lg bg-blue-600 px-4 text-sm font-extrabold text-white hover:bg-blue-700"
                  >
                    <Plus size={15} />
                    Add Vendor
                  </button>
                  <button
                    type="button"
                    onClick={printVendorDirectory}
                    className="flex h-10 items-center gap-2 rounded-lg bg-slate-900 px-4 text-sm font-extrabold text-white hover:bg-slate-700"
                  >
                    <Printer size={15} />
                    Print Vendors
                  </button>
                </div>
              </div>

              {message && (
                <p className="mb-4 rounded-lg bg-slate-50 px-4 py-3 text-xs font-extrabold text-slate-600">
                  {message}
                </p>
              )}

              {showSupplierForm && (
                <div className="mb-5 rounded-xl border border-slate-200 bg-slate-50 p-5">
                  <div className="mb-4 flex items-center justify-between gap-3">
                    <div>
                      <p className="text-sm font-extrabold text-slate-900">
                        Add Vendor
                      </p>
                      <p className="text-[11px] font-bold uppercase tracking-wide text-slate-400">
                        Supplier master data for AP sub-ledger
                      </p>
                    </div>
                    <button
                      onClick={resetSupplierForm}
                      className="rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-extrabold text-slate-500 hover:text-red-600"
                    >
                      Cancel
                    </button>
                  </div>
                  <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
                    <input value={supplierForm.name} onChange={(event) => setSupplierForm((form) => ({ ...form, name: event.target.value }))} placeholder="Vendor name" className="h-11 rounded-lg border border-slate-200 px-3 text-sm font-semibold outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 md:col-span-2" />
                    <input value={supplierForm.phone} onChange={(event) => setSupplierForm((form) => ({ ...form, phone: event.target.value }))} placeholder="Phone" className="h-11 rounded-lg border border-slate-200 px-3 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100" />
                    <input value={supplierForm.email} onChange={(event) => setSupplierForm((form) => ({ ...form, email: event.target.value }))} placeholder="Email" className="h-11 rounded-lg border border-slate-200 px-3 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100" />
                    <input value={supplierForm.contact_person} onChange={(event) => setSupplierForm((form) => ({ ...form, contact_person: event.target.value }))} placeholder="Contact person" className="h-11 rounded-lg border border-slate-200 px-3 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 md:col-span-2" />
                    <textarea value={supplierForm.address} onChange={(event) => setSupplierForm((form) => ({ ...form, address: event.target.value }))} placeholder="Address" rows={2} className="resize-none rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 md:col-span-2" />
                    <textarea value={supplierForm.notes} onChange={(event) => setSupplierForm((form) => ({ ...form, notes: event.target.value }))} placeholder="Notes" rows={2} className="resize-none rounded-lg border border-slate-200 px-3 py-2 text-sm outline-none focus:border-blue-500 focus:ring-2 focus:ring-blue-100 md:col-span-2" />
                  </div>
                  <button
                    onClick={saveSupplier}
                    disabled={!canManageUsers || saving}
                    className="mt-4 flex h-10 items-center gap-2 rounded-lg bg-blue-600 px-4 text-sm font-extrabold text-white hover:bg-blue-700 disabled:opacity-50"
                  >
                    {saving ? <RefreshCw size={15} className="animate-spin" /> : <Save size={15} />}
                    Save Vendor
                  </button>
                </div>
              )}

              <div className="mb-5 overflow-auto rounded-xl border border-emerald-100 bg-emerald-50/30">
                <table className="w-full min-w-[860px] text-left">
                  <thead className="border-b border-emerald-100 bg-white/70">
                    <tr>
                      <th className="px-5 py-3 text-[10px] font-extrabold uppercase text-emerald-700">Internal Vendor</th>
                      <th className="px-5 py-3 text-[10px] font-extrabold uppercase text-emerald-700">Transfers</th>
                      <th className="px-5 py-3 text-[10px] font-extrabold uppercase text-emerald-700">Receiving Departments</th>
                      <th className="px-5 py-3 text-right text-[10px] font-extrabold uppercase text-emerald-700">Latest</th>
                      <th className="px-5 py-3 text-right text-[10px] font-extrabold uppercase text-emerald-700">Payable</th>
                      <th className="px-5 py-3 text-right text-[10px] font-extrabold uppercase text-emerald-700">Print</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-emerald-100 bg-white">
                    {internalVendorLedgers.map((ledger) => {
                      const expanded = expandedInternalVendorKey === ledger.key;
                      return (
                        <Fragment key={ledger.key}>
                          <tr
                            onClick={() =>
                              setExpandedInternalVendorKey(
                                expanded ? null : ledger.key,
                              )
                            }
                            className={`cursor-pointer hover:bg-emerald-50/40 ${
                              expanded ? "bg-emerald-50/50" : ""
                            }`}
                          >
                            <td className="px-5 py-3">
                              <div className="flex items-start gap-2">
                                <ChevronRight
                                  size={14}
                                  className={`mt-0.5 text-emerald-400 transition-transform ${
                                    expanded ? "rotate-90 text-emerald-700" : ""
                                  }`}
                                />
                                <div>
                                  <p className="text-sm font-extrabold text-slate-900">
                                    {ledger.name}
                                  </p>
                                  <p className="text-[11px] font-bold text-slate-400">
                                    Internal payable ledger
                                  </p>
                                </div>
                              </div>
                            </td>
                            <td className="px-5 py-3 text-xs font-semibold text-slate-600">
                              <span className="rounded-full bg-emerald-50 px-3 py-1 text-[10px] font-extrabold uppercase text-emerald-700 ring-1 ring-emerald-100">
                                {ledger.transfers.length} transfers
                              </span>
                            </td>
                            <td className="px-5 py-3 text-xs font-bold text-slate-600">
                              {ledger.receivingDepartments.join(", ") || "Receiving department"}
                            </td>
                            <td className="px-5 py-3 text-right font-mono text-sm font-bold text-slate-600">
                              {ledger.latestDate || "-"}
                            </td>
                            <td className="px-5 py-3 text-right font-mono text-sm font-extrabold text-emerald-700">
                              ${fmt(ledger.total)}
                            </td>
                            <td
                              className="px-5 py-3 text-right"
                              onClick={(event) => event.stopPropagation()}
                            >
                              <button
                                type="button"
                                onClick={() => printInternalVendorLedger(ledger)}
                                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-emerald-200 px-2.5 text-[10px] font-extrabold uppercase text-emerald-700 hover:bg-emerald-50"
                              >
                                <Printer size={12} />
                                Print Ledger
                              </button>
                            </td>
                          </tr>
                          {expanded && (
                            <tr>
                              <td colSpan={6} className="bg-emerald-50/30 px-6 py-4">
                                <div className="space-y-4">
                                  <div className="grid gap-3 text-xs md:grid-cols-4">
                                    <div className="rounded-xl border border-emerald-100 bg-white p-4">
                                      <p className="text-[10px] font-bold uppercase text-emerald-700">
                                        Internal Vendor
                                      </p>
                                      <p className="font-extrabold text-slate-800">
                                        {ledger.name}
                                      </p>
                                    </div>
                                    <div className="rounded-xl border border-emerald-100 bg-white p-4">
                                      <p className="text-[10px] font-bold uppercase text-emerald-700">
                                        Transfers
                                      </p>
                                      <p className="font-mono text-lg font-extrabold text-slate-800">
                                        {ledger.transfers.length}
                                      </p>
                                    </div>
                                    <div className="rounded-xl border border-emerald-100 bg-white p-4">
                                      <p className="text-[10px] font-bold uppercase text-emerald-700">
                                        Latest
                                      </p>
                                      <p className="font-mono font-extrabold text-slate-800">
                                        {ledger.latestDate || "-"}
                                      </p>
                                    </div>
                                    <div className="rounded-xl border border-emerald-100 bg-white p-4">
                                      <p className="text-[10px] font-bold uppercase text-emerald-700">
                                        Total Payable
                                      </p>
                                      <p className="font-mono text-lg font-extrabold text-emerald-700">
                                        ${fmt(ledger.total)}
                                      </p>
                                    </div>
                                  </div>
                                  <div className="overflow-hidden rounded-xl border border-emerald-100 bg-white">
                                    <div className="flex flex-wrap items-center justify-between gap-3 border-b border-emerald-100 px-4 py-3">
                                      <p className="text-[10px] font-bold uppercase tracking-wider text-emerald-700">
                                        Transfers from {ledger.name}
                                      </p>
                                      <button
                                        type="button"
                                        onClick={() => printInternalVendorLedger(ledger)}
                                        className="inline-flex h-8 items-center gap-1.5 rounded-lg bg-emerald-600 px-3 text-[10px] font-extrabold uppercase text-white hover:bg-emerald-700"
                                      >
                                        <Printer size={12} />
                                        Print Ledger
                                      </button>
                                    </div>
                                    <table className="w-full min-w-[760px] text-left text-xs">
                                      <thead className="bg-emerald-50/60">
                                        <tr>
                                          <th className="px-4 py-2 text-[10px] font-extrabold uppercase text-emerald-700">
                                            Reference
                                          </th>
                                          <th className="px-4 py-2 text-[10px] font-extrabold uppercase text-emerald-700">
                                            Inventory
                                          </th>
                                          <th className="px-4 py-2 text-[10px] font-extrabold uppercase text-emerald-700">
                                            Receiving Department
                                          </th>
                                          <th className="px-4 py-2 text-right text-[10px] font-extrabold uppercase text-emerald-700">
                                            Qty / Unit
                                          </th>
                                          <th className="px-4 py-2 text-right text-[10px] font-extrabold uppercase text-emerald-700">
                                            Amount
                                          </th>
                                          <th className="px-4 py-2 text-right text-[10px] font-extrabold uppercase text-emerald-700">
                                            Print
                                          </th>
                                        </tr>
                                      </thead>
                                      <tbody className="divide-y divide-emerald-100">
                                        {ledger.transfers.map((transfer) => (
                                          <tr key={transfer.id}>
                                            <td className="px-4 py-2">
                                              <p className="font-mono font-extrabold text-slate-800">
                                                {transfer.reference}
                                              </p>
                                              <p className="text-[10px] font-bold text-slate-400">
                                                {(transfer.confirmed_at || transfer.created_at || "").slice(0, 10) || "-"}
                                              </p>
                                            </td>
                                            <td className="px-4 py-2 font-bold text-slate-600">
                                              {transfer.part_name || "Inventory transfer"}
                                            </td>
                                            <td className="px-4 py-2 font-bold text-slate-600">
                                              {transfer.to_department || "Receiving department"}
                                            </td>
                                            <td className="px-4 py-2 text-right font-mono font-bold text-slate-600">
                                              {Number(transfer.quantity).toFixed(2)} @ ${fmt(transfer.unit_cost)}
                                            </td>
                                            <td className="px-4 py-2 text-right font-mono font-extrabold text-emerald-700">
                                              ${fmt(transfer.amount)}
                                            </td>
                                            <td className="px-4 py-2 text-right">
                                              <button
                                                type="button"
                                                onClick={() =>
                                                  printInternalPayableTransfer(transfer)
                                                }
                                                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-emerald-200 px-2.5 text-[10px] font-extrabold uppercase text-emerald-700 hover:bg-emerald-50"
                                              >
                                                <Printer size={12} />
                                                Print
                                              </button>
                                            </td>
                                          </tr>
                                        ))}
                                      </tbody>
                                    </table>
                                  </div>
                                </div>
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      );
                    })}
                    {internalVendorLedgers.length === 0 && (
                      <tr>
                        <td colSpan={6} className="px-5 py-8 text-center text-xs font-bold text-slate-400">
                          No internal department transfer ledger entries yet.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>

              <div className="overflow-auto rounded-xl border border-slate-100">
                <table className="w-full min-w-[680px] text-left">
                  <thead className="border-b border-slate-200 bg-slate-50">
                    <tr>
                      <th className="px-5 py-3 text-[10px] font-extrabold uppercase text-slate-400">Vendor</th>
                      <th className="px-5 py-3 text-[10px] font-extrabold uppercase text-slate-400">Contact</th>
                      <th className="px-5 py-3 text-[10px] font-extrabold uppercase text-slate-400">Ledger Role</th>
                      <th className="px-5 py-3 text-right text-[10px] font-extrabold uppercase text-slate-400">Status</th>
                      <th className="px-5 py-3 text-right text-[10px] font-extrabold uppercase text-slate-400">Print</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredSuppliers.map((supplier) => {
                      const expanded = expandedVendorId === supplier.id;
                      const vendorPurchases = getSupplierPurchases(supplier);
                      const vendorPayables = getSupplierPayableEntries(supplier);
                      const openPayable = supplierPayableBalance(supplier);
                      const totalPurchased = vendorPurchases.reduce(
                        (sum, purchase) => sum + Number(purchase.total_amount || 0),
                        0,
                      );
                      const totalPaid = vendorPurchases.reduce(
                        (sum, purchase) => sum + Number(purchase.amount_paid || 0),
                        0,
                      );
                      return (
                        <Fragment key={supplier.id}>
                          <tr
                            onClick={() =>
                              setExpandedVendorId(expanded ? null : supplier.id)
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
                                  <p className="text-sm font-extrabold text-slate-900">
                                    {supplier.name}
                                  </p>
                                  <p className="text-[11px] font-bold text-slate-400">
                                    {supplier.address || "No address"}
                                  </p>
                                </div>
                              </div>
                            </td>
                            <td className="px-5 py-3 text-xs font-semibold text-slate-600">
                              <p>{supplier.contact_person || "No contact person"}</p>
                              <p className="text-slate-400">
                                {supplier.phone || supplier.email || "No contact"}
                              </p>
                            </td>
                            <td className="px-5 py-3">
                              <span className="rounded-full bg-slate-100 px-3 py-1 text-[10px] font-extrabold uppercase text-slate-600">
                                Accounts Payable
                              </span>
                            </td>
                            <td className="px-5 py-3 text-right">
                              <span
                                className={`rounded-full px-3 py-1.5 text-[10px] font-extrabold uppercase ${
                                  supplier.is_active
                                    ? "bg-green-100 text-green-700"
                                    : "bg-slate-100 text-slate-500"
                                }`}
                              >
                                {supplier.is_active ? "Active" : "Inactive"}
                              </span>
                            </td>
                            <td
                              className="px-5 py-3 text-right"
                              onClick={(event) => event.stopPropagation()}
                            >
                              <button
                                type="button"
                                onClick={() => printVendorReport(supplier)}
                                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-blue-200 px-2.5 text-[10px] font-extrabold uppercase text-blue-600 hover:bg-blue-50"
                              >
                                <Printer size={12} />
                                Print
                              </button>
                            </td>
                          </tr>
                          {expanded && (
                            <tr>
                              <td colSpan={5} className="bg-slate-50 px-6 py-4">
                                <div className="grid gap-5 lg:grid-cols-[300px_1fr]">
                                  <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4 text-xs">
                                    <div>
                                      <p className="text-[10px] font-bold uppercase text-slate-400">
                                        Vendor Name
                                      </p>
                                      <p className="text-sm font-extrabold text-slate-900">
                                        {supplier.name}
                                      </p>
                                    </div>
                                    <div className="grid grid-cols-2 gap-3">
                                      <div>
                                        <p className="text-[10px] font-bold uppercase text-slate-400">
                                          Phone
                                        </p>
                                        <p className="font-bold text-slate-700">
                                          {supplier.phone || "-"}
                                        </p>
                                      </div>
                                      <div>
                                        <p className="text-[10px] font-bold uppercase text-slate-400">
                                          Email
                                        </p>
                                        <p className="break-all font-bold text-slate-700">
                                          {supplier.email || "-"}
                                        </p>
                                      </div>
                                      <div>
                                        <p className="text-[10px] font-bold uppercase text-slate-400">
                                          Contact
                                        </p>
                                        <p className="font-bold text-slate-700">
                                          {supplier.contact_person || "-"}
                                        </p>
                                      </div>
                                      <div>
                                        <p className="text-[10px] font-bold uppercase text-slate-400">
                                          Updated
                                        </p>
                                        <p className="font-mono font-bold text-slate-700">
                                          {supplier.updated_at?.slice(0, 10) || "-"}
                                        </p>
                                      </div>
                                    </div>
                                    <div>
                                      <p className="text-[10px] font-bold uppercase text-slate-400">
                                        Address
                                      </p>
                                      <p className="font-semibold text-slate-600">
                                        {supplier.address || "No address recorded."}
                                      </p>
                                    </div>
                                    <div>
                                      <p className="text-[10px] font-bold uppercase text-slate-400">
                                        Notes
                                      </p>
                                      <p className="font-semibold text-slate-600">
                                        {supplier.notes || "No notes recorded."}
                                      </p>
                                    </div>
                                    <button
                                      type="button"
                                      onClick={() => printVendorReport(supplier)}
                                      className="flex h-9 w-full items-center justify-center gap-2 rounded-lg bg-slate-900 text-xs font-extrabold uppercase text-white hover:bg-slate-700"
                                    >
                                      <Printer size={13} />
                                      Print Vendor Statement
                                    </button>
                                  </div>
                                  <div className="space-y-4">
                                    <div className="grid gap-3 md:grid-cols-3">
                                      <div className="rounded-xl border border-slate-200 bg-white p-4">
                                        <p className="text-[10px] font-bold uppercase text-slate-400">
                                          Purchases
                                        </p>
                                        <p className="font-mono text-lg font-extrabold text-slate-900">
                                          {vendorPurchases.length}
                                        </p>
                                      </div>
                                      <div className="rounded-xl border border-slate-200 bg-white p-4">
                                        <p className="text-[10px] font-bold uppercase text-slate-400">
                                          Total Purchased
                                        </p>
                                        <p className="font-mono text-lg font-extrabold text-slate-900">
                                          ${fmt(totalPurchased)}
                                        </p>
                                      </div>
                                      <div className="rounded-xl border border-slate-200 bg-white p-4">
                                        <p className="text-[10px] font-bold uppercase text-slate-400">
                                          Open Payable
                                        </p>
                                        <p className="font-mono text-lg font-extrabold text-blue-600">
                                          ${fmt(openPayable)}
                                        </p>
                                      </div>
                                    </div>
                                    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                                      <div className="border-b border-slate-100 px-4 py-3">
                                        <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                                          Purchase documents
                                        </p>
                                      </div>
                                      {vendorPurchases.length > 0 ? (
                                        <table className="w-full min-w-[640px] text-left text-xs">
                                          <thead className="bg-slate-50">
                                            <tr>
                                              <th className="px-4 py-2 text-[10px] font-extrabold uppercase text-slate-400">
                                                Purchase
                                              </th>
                                              <th className="px-4 py-2 text-[10px] font-extrabold uppercase text-slate-400">
                                                Location
                                              </th>
                                              <th className="px-4 py-2 text-right text-[10px] font-extrabold uppercase text-slate-400">
                                                Total
                                              </th>
                                              <th className="px-4 py-2 text-right text-[10px] font-extrabold uppercase text-slate-400">
                                                Paid
                                              </th>
                                              <th className="px-4 py-2 text-right text-[10px] font-extrabold uppercase text-slate-400">
                                                Status
                                              </th>
                                            </tr>
                                          </thead>
                                          <tbody className="divide-y divide-slate-100">
                                            {vendorPurchases.map((purchase) => (
                                              <tr key={purchase.id}>
                                                <td className="px-4 py-2">
                                                  <p className="font-mono font-extrabold text-slate-800">
                                                    {purchase.purchase_number}
                                                  </p>
                                                  <p className="text-[10px] font-bold text-slate-400">
                                                    {purchase.created_at?.slice(0, 10)}
                                                  </p>
                                                </td>
                                                <td className="px-4 py-2 font-bold text-slate-600">
                                                  {purchase.location_name || "-"}
                                                </td>
                                                <td className="px-4 py-2 text-right font-mono font-bold text-slate-700">
                                                  ${fmt(purchase.total_amount)}
                                                </td>
                                                <td className="px-4 py-2 text-right font-mono font-bold text-green-600">
                                                  ${fmt(purchase.amount_paid)}
                                                </td>
                                                <td className="px-4 py-2 text-right">
                                                  <span className="rounded-full bg-slate-100 px-2 py-1 text-[10px] font-extrabold uppercase text-slate-600">
                                                    {purchase.payment_status}
                                                  </span>
                                                </td>
                                              </tr>
                                            ))}
                                          </tbody>
                                        </table>
                                      ) : (
                                        <p className="px-4 py-5 text-sm font-bold text-slate-400">
                                          No purchase documents found for this vendor.
                                        </p>
                                      )}
                                    </div>
                                    <div className="overflow-hidden rounded-xl border border-slate-200 bg-white">
                                      <div className="border-b border-slate-100 px-4 py-3">
                                        <p className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                                          Payable journal lines
                                        </p>
                                      </div>
                                      {vendorPayables.length > 0 ? (
                                        <table className="w-full min-w-[560px] text-left text-xs">
                                          <tbody className="divide-y divide-slate-100">
                                            {vendorPayables.map((entry) => (
                                              <tr key={entry.id}>
                                                <td className="px-4 py-2">
                                                  <p className="font-mono font-extrabold text-slate-800">
                                                    {entry.reference}
                                                  </p>
                                                  <p className="font-semibold text-slate-500">
                                                    {entry.description}
                                                  </p>
                                                </td>
                                                <td className="px-4 py-2 font-mono font-bold text-slate-500">
                                                  {entry.entry_date?.slice(0, 10)}
                                                </td>
                                                <td className="px-4 py-2 text-right font-mono font-extrabold text-blue-600">
                                                  ${fmt(entry.amount)}
                                                </td>
                                              </tr>
                                            ))}
                                          </tbody>
                                        </table>
                                      ) : (
                                        <p className="px-4 py-5 text-sm font-bold text-slate-400">
                                          No payable journal lines found for this vendor.
                                        </p>
                                      )}
                                    </div>
                                    {totalPaid > 0 && (
                                      <p className="text-right text-[11px] font-bold uppercase text-slate-400">
                                        Paid through purchase records: ${fmt(totalPaid)}
                                      </p>
                                    )}
                                  </div>
                                </div>
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      );
                    })}
                    {filteredSuppliers.length === 0 && (
                      <tr>
                        <td colSpan={5} className="px-5 py-12 text-center text-sm font-bold text-slate-400">
                          No vendors found.
                        </td>
                      </tr>
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        </div>
      )}

      {!loading && activeTab === "controls" && (
        <div className="space-y-6">
          <div className="grid gap-5 md:grid-cols-3">
            <StatCard
              label="AR Control"
              value={`$${fmt(arOpen)}`}
              sub="Reconcile to AR ledgers"
              icon={CreditCard}
            />
            <StatCard
              label="AP Control"
              value={`$${fmt(accountsPayable)}`}
              sub="Reconcile to vendor ledgers"
              icon={Landmark}
              tone="green"
            />
            <StatCard
              label="Journal Lines"
              value={String(journals.length)}
              sub="General ledger source rows"
              icon={BookOpen}
              tone="slate"
            />
          </div>
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <p className="text-sm font-extrabold text-slate-900">
                  Manual Journal Entry
                </p>
                <p className="text-[11px] font-bold uppercase tracking-wide text-slate-400">
                  Balanced double-entry corrections for the general ledger
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-end gap-3">
                {departmentFilter.enabled && (
                  <DepartmentFilter
                    departments={departmentFilter.departments}
                    value={departmentFilter.value}
                    onChange={departmentFilter.setValue}
                    allLabel="All Departments"
                    compact
                  />
                )}
                <button
                  onClick={() => setShowJournalForm((value) => !value)}
                  className="flex h-10 items-center gap-2 rounded-lg bg-blue-600 px-4 text-sm font-extrabold text-white hover:bg-blue-700"
                >
                  <Plus size={15} />
                  Journal Entry
                </button>
              </div>
            </div>

            {showJournalForm && (
              <div className="mt-5 rounded-xl border border-slate-200 bg-slate-50 p-5">
                <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-6">
                  <input
                    type="date"
                    value={journalForm.entry_date}
                    onChange={(event) =>
                      setJournalForm((form) => ({
                        ...form,
                        entry_date: event.target.value,
                      }))
                    }
                    className="h-11 rounded-lg border border-slate-200 px-3 text-sm font-semibold outline-none focus:border-blue-500"
                  />
                  <input
                    value={journalForm.reference}
                    onChange={(event) =>
                      setJournalForm((form) => ({
                        ...form,
                        reference: event.target.value,
                      }))
                    }
                    placeholder="Reference"
                    className="h-11 rounded-lg border border-slate-200 px-3 text-sm font-semibold outline-none focus:border-blue-500"
                  />
                  <select
                    value={journalForm.debit_account_id}
                    onChange={(event) =>
                      setJournalForm((form) => ({
                        ...form,
                        debit_account_id: event.target.value,
                      }))
                    }
                    className="h-11 rounded-lg border border-slate-200 px-3 text-sm font-semibold outline-none focus:border-blue-500 xl:col-span-2"
                  >
                    <option value="">Debit account</option>
                    {chartAccounts.map((account) => (
                      <option key={account.id} value={account.id}>
                        {account.name} / {account.type}
                      </option>
                    ))}
                  </select>
                  <select
                    value={journalForm.credit_account_id}
                    onChange={(event) =>
                      setJournalForm((form) => ({
                        ...form,
                        credit_account_id: event.target.value,
                      }))
                    }
                    className="h-11 rounded-lg border border-slate-200 px-3 text-sm font-semibold outline-none focus:border-blue-500 xl:col-span-2"
                  >
                    <option value="">Credit account</option>
                    {chartAccounts.map((account) => (
                      <option key={account.id} value={account.id}>
                        {account.name} / {account.type}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={journalForm.amount}
                    onChange={(event) =>
                      setJournalForm((form) => ({
                        ...form,
                        amount: event.target.value,
                      }))
                    }
                    placeholder="Amount"
                    className="h-11 rounded-lg border border-slate-200 px-3 text-sm font-semibold outline-none focus:border-blue-500"
                  />
                  <select
                    value={journalForm.entry_type}
                    onChange={(event) =>
                      setJournalForm((form) => ({
                        ...form,
                        entry_type: event.target.value,
                      }))
                    }
                    className="h-11 rounded-lg border border-slate-200 px-3 text-sm font-semibold outline-none focus:border-blue-500"
                  >
                    <option value="correction">Correction</option>
                    <option value="manual">Manual</option>
                  </select>
                  <input
                    value={journalForm.description}
                    onChange={(event) =>
                      setJournalForm((form) => ({
                        ...form,
                        description: event.target.value,
                      }))
                    }
                    placeholder="Description"
                    className="h-11 rounded-lg border border-slate-200 px-3 text-sm font-semibold outline-none focus:border-blue-500 md:col-span-2 xl:col-span-4"
                  />
                </div>
                <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                  <p className="text-[11px] font-bold uppercase text-slate-400">
                    Debit total and credit total must be equal before posting.
                    {isManagement && selectedDepartmentQuery
                      ? " This journal will be tagged to the selected department."
                      : ""}
                  </p>
                  <div className="flex gap-2">
                    <button
                      onClick={resetJournalForm}
                      className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-bold text-slate-600 hover:bg-slate-50"
                    >
                      Cancel
                    </button>
                    <button
                      onClick={saveJournalEntry}
                      disabled={saving}
                      className="flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-bold text-white hover:bg-blue-700 disabled:opacity-50"
                    >
                      {saving ? (
                        <RefreshCw size={15} className="animate-spin" />
                      ) : (
                        <Save size={15} />
                      )}
                      Post Journal
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 px-5 py-4">
              <div>
                <p className="text-sm font-extrabold text-slate-900">
                  Double-entry journal evidence
                </p>
                <p className="text-[11px] font-bold uppercase tracking-wide text-slate-400">
                  IAS 1 presentation support and control account trail
                </p>
              </div>
              {departmentFilter.enabled && (
                <DepartmentFilter
                  departments={departmentFilter.departments}
                  value={departmentFilter.value}
                  onChange={departmentFilter.setValue}
                  allLabel="All Departments"
                  compact
                />
              )}
            </div>
            <table className="w-full min-w-[850px] text-left">
              <thead className="border-b border-slate-200 bg-slate-50">
                <tr>
                  <th className="px-5 py-3 text-[10px] font-extrabold uppercase text-slate-400">Reference</th>
                  {isManagement && (
                    <th className="px-5 py-3 text-[10px] font-extrabold uppercase text-slate-400">Department</th>
                  )}
                  <th className="px-5 py-3 text-[10px] font-extrabold uppercase text-slate-400">Description</th>
                  <th className="px-5 py-3 text-[10px] font-extrabold uppercase text-slate-400">Entry</th>
                  <th className="px-5 py-3 text-right text-[10px] font-extrabold uppercase text-slate-400">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {journals.slice(0, 150).map((entry) => (
                  <tr key={entry.id} className="hover:bg-blue-50/30">
                    <td className="px-5 py-3">
                      <p className="font-mono text-xs font-extrabold text-slate-900">
                        {entry.reference || `JE-${entry.id}`}
                      </p>
                      <p className="text-[10px] font-bold text-slate-400">
                        {entry.entry_date?.slice(0, 10)} / {entry.module || "general"}
                      </p>
                    </td>
                    {isManagement && (
                      <td className="px-5 py-3">
                        <DepartmentBadge
                          name={entry.department_name}
                          type={entry.department_type}
                          compact
                        />
                      </td>
                    )}
                    <td className="px-5 py-3 text-xs font-semibold text-slate-600">
                      {entry.description || "Journal entry"}
                    </td>
                    <td className="px-5 py-3 text-xs font-bold text-slate-500">
                      DR {entry.debit_account} / CR {entry.credit_account}
                    </td>
                    <td className="px-5 py-3 text-right font-mono text-sm font-extrabold">
                      ${fmt(entry.amount)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}
