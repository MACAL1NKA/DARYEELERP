import {
  BrowserRouter as Router,
  Routes,
  Route,
  Navigate,
} from "react-router-dom";
import type { ReactElement } from "react";
import { AuthProvider, useAuth } from "./AuthContext";
import { SettingsProvider, useSettings } from "./SettingsContext";
import type { ModuleName } from "./SettingsContext";
import Sidebar from "./components/Sidebar";
import { ToastProvider } from "./components/ToastProvider";
import Login from "./pages/Login";
import CashSales from "./pages/CashSales";
import Cashier from "./pages/Cashier";
import Inventory from "./pages/Inventory";
import Dashboard from "./pages/Dashboard";
import Accounting from "./pages/Accounting";
import Ledgers from "./pages/Ledgers";
import CreditSales from "./pages/CreditSales";
import AdminPanel from "./pages/AdminPanel";
import Settings from "./pages/Settings";
import StockLookup from "./pages/StockLookup";
import Others from "./pages/Others";
import NotificationsDropdown from "./components/NotificationsDropdown";

// ── Route guard: redirect to "/" when canAccess returns false ──────
function Guard({
  module,
  children,
}: {
  module: ModuleName;
  children: ReactElement;
}) {
  const { canAccess } = useSettings();
  return canAccess(module) ? children : <Navigate to="/" replace />;
}

// ── AppShell ──────────────────────────────────────────────────────

function AppShell() {
  const { user, loading, logout } = useAuth();
  const { canAccess, isSellingDept } = useSettings();

  if (loading) {
    return (
      <div className="min-h-screen bg-slate-900 flex items-center justify-center">
        <div className="flex flex-col items-center gap-4">
          <div className="w-10 h-10 border-4 border-blue-500 border-t-transparent rounded-full animate-spin" />
          <p className="text-slate-400 text-sm font-medium">
            Loading Daryeel ERP...
          </p>
        </div>
      </div>
    );
  }

  if (!user) return <Login />;

  // Role → avatar color
  const avatarColor =
    user.role === "admin"
      ? "bg-red-500"
      : user.role === "manager"
        ? "bg-purple-500"
        : user.role === "accountant"
          ? "bg-purple-400"
          : user.role === "staff" || user.role === "store"
            ? "bg-blue-600"
            : /* cashier */ "bg-teal-500";

  // Role label shown in header
  const roleLabel = user.department?.name
    ? `${user.department.name} · ${user.role}`
    : user.role === "cashier"
      ? "Selling Dept"
      : user.role === "accountant"
        ? "Accounting"
        : user.role;

  return (
    <div className="flex h-screen overflow-hidden bg-slate-50">
      <Sidebar />

      <main className="flex-1 flex flex-col min-w-0 overflow-y-auto">
        {/* Top header */}
        <header className="h-16 bg-white border-b border-slate-200 flex items-center justify-between px-8 flex-shrink-0 sticky top-0 z-20">
          <div />
          <div className="flex items-center gap-4">
            <div className="flex items-center gap-2.5">
              <div
                className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-extrabold text-white flex-shrink-0 ${avatarColor}`}
              >
                {user.full_name.charAt(0).toUpperCase()}
              </div>
              <div>
                <p className="text-xs font-bold text-slate-800 leading-none">
                  {user.full_name}
                </p>
                <p className="text-[10px] text-slate-400 uppercase font-bold tracking-wider">
                  {roleLabel}
                </p>
              </div>
            </div>

            {/* Read-only badge for accountant */}
            {user.role === "accountant" && (
              <span className="text-[10px] font-bold px-2 py-1 bg-amber-100 text-amber-700 rounded-full border border-amber-200 uppercase tracking-wider">
                View Only
              </span>
            )}

            <NotificationsDropdown />

            <span className="text-xs font-medium px-2.5 py-1 bg-green-100 text-green-700 rounded-full">
              System Online
            </span>
            <button
              onClick={logout}
              className="text-xs font-bold text-slate-500 hover:text-red-600 border border-slate-200 hover:border-red-200 px-3 py-1.5 rounded-lg transition-colors"
            >
              Sign Out
            </button>
          </div>
        </header>

        {/* Routes */}
        <Routes>
          {/*
            Dashboard:
            - Selling-dept (cashier) who can't access inventory
              → redirect to /stock-lookup automatically
            - Everyone else → Dashboard
          */}
          <Route
            path="/"
            element={
              isSellingDept && !canAccess("inventory") ? (
                <Navigate to="/stock-lookup" replace />
              ) : (
                <Dashboard />
              )
            }
          />

          {/* Stock Lookup — cashier default landing */}
          <Route
            path="/stock-lookup"
            element={
              <Guard module="stock_lookup">
                <StockLookup />
              </Guard>
            }
          />

          {/* Cashier */}
          <Route
            path="/cashier"
            element={
              <Guard module="cashier">
                <Cashier />
              </Guard>
            }
          />

          {/* Cash Sales */}
          <Route
            path="/cash-sales"
            element={
              <Guard module="cash_sales">
                <CashSales />
              </Guard>
            }
          />

          {/* Credit Sales */}
          <Route
            path="/credit-sales"
            element={
              <Guard module="credit_sales">
                <CreditSales />
              </Guard>
            }
          />

          {/* Inventory — store dept + management only */}
          <Route
            path="/inventory"
            element={
              <Guard module="inventory">
                <Inventory />
              </Guard>
            }
          />

          {/* Accounting — management/accountant only */}
          <Route
            path="/accounting"
            element={
              <Guard module="accounting">
                <Accounting />
              </Guard>
            }
          />

          {/* IFRS Ledgers */}
          <Route
            path="/ledgers"
            element={
              <Guard module="ledgers">
                <Ledgers />
              </Guard>
            }
          />

          {/* Admin Panel */}
          <Route
            path="/admin"
            element={
              <Guard module="admin_panel">
                <AdminPanel />
              </Guard>
            }
          />

          {/* Settings — admin only */}
          <Route
            path="/settings"
            element={
              <Guard module="settings">
                <Settings />
              </Guard>
            }
          />

          {/* Others — admin only */}
          <Route
            path="/others"
            element={
              <Guard module="others">
                <Others />
              </Guard>
            }
          />

          {/* Catch-all */}
          <Route
            path="*"
            element={
              <Navigate to={isSellingDept ? "/stock-lookup" : "/"} replace />
            }
          />
        </Routes>
      </main>
    </div>
  );
}

// ── Root ──────────────────────────────────────────────────────────
export default function App() {
  return (
    <AuthProvider>
      <ToastProvider>
        <SettingsProvider>
          <Router>
            <AppShell />
          </Router>
        </SettingsProvider>
      </ToastProvider>
    </AuthProvider>
  );
}
