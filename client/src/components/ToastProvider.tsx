import { createContext, useCallback, useContext, useMemo, useState } from "react";
import type { ReactNode } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Info,
  X,
  XCircle,
} from "lucide-react";

type ToastType = "success" | "error" | "warning" | "info";

type ToastInput = {
  type?: ToastType;
  title?: string;
  message: string;
  duration?: number;
};

type Toast = Required<Omit<ToastInput, "duration">> & {
  id: string;
  duration: number;
};

type ToastContextValue = {
  showToast: (input: ToastInput | string) => void;
  success: (message: string, title?: string) => void;
  error: (message: string, title?: string) => void;
  warning: (message: string, title?: string) => void;
  info: (message: string, title?: string) => void;
};

const ToastContext = createContext<ToastContextValue | null>(null);

const styles: Record<
  ToastType,
  {
    icon: typeof CheckCircle2;
    title: string;
    shell: string;
    iconWrap: string;
    titleText: string;
  }
> = {
  success: {
    icon: CheckCircle2,
    title: "Done",
    shell: "border-emerald-200 bg-emerald-50 text-emerald-900",
    iconWrap: "bg-emerald-100 text-emerald-700",
    titleText: "text-emerald-950",
  },
  error: {
    icon: XCircle,
    title: "Action needed",
    shell: "border-red-200 bg-red-50 text-red-900",
    iconWrap: "bg-red-100 text-red-700",
    titleText: "text-red-950",
  },
  warning: {
    icon: AlertTriangle,
    title: "Check this",
    shell: "border-amber-200 bg-amber-50 text-amber-900",
    iconWrap: "bg-amber-100 text-amber-700",
    titleText: "text-amber-950",
  },
  info: {
    icon: Info,
    title: "Notice",
    shell: "border-blue-200 bg-blue-50 text-blue-900",
    iconWrap: "bg-blue-100 text-blue-700",
    titleText: "text-blue-950",
  },
};

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);

  const removeToast = useCallback((id: string) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  const showToast = useCallback(
    (input: ToastInput | string) => {
      const payload: ToastInput =
        typeof input === "string" ? { message: input, type: "info" } : input;
      const type = payload.type || "info";
      const duration =
        payload.duration ?? (type === "error" || type === "warning" ? 4500 : 3200);
      const id = `${Date.now()}-${Math.random().toString(36).slice(2)}`;
      const toast: Toast = {
        id,
        type,
        title: payload.title || styles[type].title,
        message: payload.message,
        duration,
      };

      setToasts((current) => [...current.slice(-3), toast]);
      window.setTimeout(() => removeToast(id), duration);
    },
    [removeToast],
  );

  const value = useMemo<ToastContextValue>(
    () => ({
      showToast,
      success: (message, title) =>
        showToast({ type: "success", title, message }),
      error: (message, title) => showToast({ type: "error", title, message }),
      warning: (message, title) =>
        showToast({ type: "warning", title, message }),
      info: (message, title) => showToast({ type: "info", title, message }),
    }),
    [showToast],
  );

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div className="pointer-events-none fixed right-5 top-5 z-[9999] flex w-[min(420px,calc(100vw-2rem))] flex-col gap-3">
        {toasts.map((toast) => {
          const style = styles[toast.type];
          const Icon = style.icon;
          return (
            <div
              key={toast.id}
              role={toast.type === "error" ? "alert" : "status"}
              className={`pointer-events-auto flex items-start gap-3 rounded-xl border px-4 py-3 shadow-xl shadow-slate-900/10 ring-1 ring-white/60 backdrop-blur ${style.shell}`}
            >
              <span
                className={`mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${style.iconWrap}`}
              >
                <Icon size={18} strokeWidth={2.5} />
              </span>
              <div className="min-w-0 flex-1">
                <p className={`text-sm font-extrabold ${style.titleText}`}>
                  {toast.title}
                </p>
                <p className="mt-0.5 whitespace-pre-line break-words text-sm font-semibold leading-5 opacity-90">
                  {toast.message}
                </p>
              </div>
              <button
                type="button"
                aria-label="Dismiss notification"
                onClick={() => removeToast(toast.id)}
                className="rounded-full p-1 text-current opacity-50 transition hover:bg-white/70 hover:opacity-90"
              >
                <X size={16} />
              </button>
            </div>
          );
        })}
      </div>
    </ToastContext.Provider>
  );
}

export function useToast() {
  const context = useContext(ToastContext);
  if (!context) {
    throw new Error("useToast must be used inside ToastProvider");
  }
  return context;
}
