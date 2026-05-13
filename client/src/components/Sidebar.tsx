import {
  LayoutDashboard,
  Package,
  Receipt,
  CreditCard,
  DollarSign,
  Settings,
  Users,
  BookOpen,
  Landmark,
  Search,
  ChevronRight,
  Wrench,
} from "lucide-react";
import { useRef, useState, type ReactElement } from "react";
import { Link, useLocation } from "react-router-dom";
import { useAuth } from "../AuthContext";
import { useSettings, type ModuleName } from "../SettingsContext";

// ── Nav item definition ───────────────────────────────────────────
interface NavItem {
  name: string;
  icon: ReactElement;
  path: string;
  module: ModuleName;
}

const ALL_NAV_ITEMS: NavItem[] = [
  {
    name: "Dashboard",
    icon: <LayoutDashboard size={19} />,
    path: "/",
    module: "dashboard",
  },
  {
    name: "Stock Search",
    icon: <Search size={19} />,
    path: "/stock-lookup",
    module: "stock_lookup",
  },
  {
    name: "Cash Sales",
    icon: <Receipt size={19} />,
    path: "/cash-sales",
    module: "cash_sales",
  },
  {
    name: "Credit Sales",
    icon: <CreditCard size={19} />,
    path: "/credit-sales",
    module: "credit_sales",
  },
  {
    name: "Inventory",
    icon: <Package size={19} />,
    path: "/inventory",
    module: "inventory",
  },
  {
    name: "Accounting",
    icon: <BookOpen size={19} />,
    path: "/accounting",
    module: "accounting",
  },
  {
    name: "Ledgers",
    icon: <Landmark size={19} />,
    path: "/ledgers",
    module: "ledgers",
  },
  {
    name: "Cashier",
    icon: <DollarSign size={19} />,
    path: "/cashier",
    module: "cashier",
  },
  {
    name: "Admin Panel",
    icon: <Users size={19} />,
    path: "/admin",
    module: "admin_panel",
  },
  {
    name: "Master Data",
    icon: <Wrench size={19} />,
    path: "/others",
    module: "others",
  },
  {
    name: "Settings",
    icon: <Settings size={19} />,
    path: "/settings",
    module: "settings",
  },
];

export default function Sidebar() {
  const location = useLocation();
  const { user } = useAuth();
  const { canAccess, isSellingDept, isStoreDept, isManagement } = useSettings();
  const [isOpen, setIsOpen] = useState(false);
  const sidebarRef = useRef<HTMLDivElement | null>(null);

  if (!user) return null;

  // ── Department label + colors ─────────────────────────────────
  const dept = isManagement
    ? {
        label: user.department?.name || "Management",
        bg: "bg-purple-700",
        text: "text-purple-200",
      }
    : isStoreDept
      ? {
          label: user.department?.name || "Store Dept",
          bg: "bg-blue-700",
          text: "text-blue-200",
        }
      : isSellingDept
        ? {
            label: user.department?.name || "Selling Dept",
            bg: "bg-teal-700",
            text: "text-teal-200",
          }
        : { label: user.role, bg: "bg-slate-700", text: "text-slate-300" };

  const avatarBg =
    user.role === "admin"
      ? "bg-red-500"
      : user.role === "manager"
        ? "bg-purple-500"
        : user.role === "accountant"
          ? "bg-purple-400"
          : isStoreDept
            ? "bg-blue-600"
            : /* cashier */ "bg-teal-500";

  // ── Filter nav items to what the user can access ──────────────
  const visibleItems = ALL_NAV_ITEMS.filter((item) => canAccess(item.module));

  // Selling-dept: hide Dashboard (they land on Stock Search instead)
  const filteredItems =
    isSellingDept && !canAccess("inventory")
      ? visibleItems.filter((i) => i.path !== "/")
      : visibleItems;

  const closeSidebar = () => {
    setIsOpen(false);
    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
  };

  return (
    <div
      ref={sidebarRef}
      onMouseEnter={() => setIsOpen(true)}
      onMouseLeave={() => setIsOpen(false)}
      onFocusCapture={() => setIsOpen(true)}
      onBlurCapture={(event) => {
        const nextFocus = event.relatedTarget;
        if (
          !(nextFocus instanceof Node) ||
          !sidebarRef.current?.contains(nextFocus)
        ) {
          setIsOpen(false);
        }
      }}
      className={`fixed left-0 top-0 z-40 h-screen transition-[width] duration-200 ${
        isOpen ? "w-64" : "w-3"
      }`}
    >
      <div className="absolute left-0 top-0 h-full w-3 bg-slate-900/90 border-r border-white/10" />
      <nav
        className={`w-64 h-screen bg-slate-900 text-white p-5 fixed left-0 top-0 flex flex-col shadow-2xl transition-transform duration-200 ease-out ${
          isOpen ? "translate-x-0" : "-translate-x-[252px]"
        }`}
      >
        {/* Brand */}
        <div className="mb-6">
          <h1 className="text-xl font-bold text-blue-400 tracking-tight">
            DARYEEL ERP
          </h1>
          <p className="text-[11px] text-slate-400 mt-0.5">
            Inventory & Accounting
          </p>
        </div>

        {/* Department badge */}
        <div className={`${dept.bg} rounded-xl px-3 py-2.5 mb-5`}>
          <p className="text-[10px] font-bold text-white/60 uppercase tracking-wider">
            Department
          </p>
          <p className="text-sm font-bold text-white">{dept.label}</p>
          <p
            className={`text-[10px] mt-0.5 capitalize font-semibold ${dept.text}`}
          >
            {user.role}
            {user.role === "accountant" && (
              <span className="ml-1.5 bg-white/20 text-white text-[9px] font-bold px-1.5 py-0.5 rounded-full uppercase">
                View Only
              </span>
            )}
          </p>
        </div>

        {/* Nav links */}
        <ul className="space-y-0.5 flex-1 overflow-y-auto">
          {filteredItems.map((item) => {
            const isActive =
              item.path === "/"
                ? location.pathname === "/"
                : location.pathname.startsWith(item.path);

            return (
              <li key={item.path + item.module}>
                <Link
                  to={item.path}
                  onClick={closeSidebar}
                  className={`flex items-center gap-3 px-3 py-2.5 rounded-xl transition-all text-sm font-semibold ${
                    isActive
                      ? "bg-blue-600 text-white"
                      : "text-slate-300 hover:bg-slate-800 hover:text-white"
                  }`}
                >
                  {item.icon}
                  <span>{item.name}</span>
                  {isActive && (
                    <ChevronRight size={14} className="ml-auto opacity-60" />
                  )}
                </Link>
              </li>
            );
          })}
        </ul>

        {/* Current user footer */}
        <div className="pt-4 mt-2 border-t border-slate-700/60 flex items-center gap-2.5">
          <div
            className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-extrabold text-white flex-shrink-0 ${avatarBg}`}
          >
            {user.full_name.charAt(0).toUpperCase()}
          </div>
          <div className="min-w-0">
            <p className="text-xs font-bold text-white truncate">
              {user.full_name}
            </p>
            <p className="text-[10px] text-slate-400 capitalize">{user.role}</p>
          </div>
        </div>
      </nav>
    </div>
  );
}
