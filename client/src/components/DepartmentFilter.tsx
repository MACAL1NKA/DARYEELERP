import { useCallback, useEffect, useMemo, useState } from "react";
import { Building2, Filter } from "lucide-react";
import API_BASE_URL from "../config";
import { useAuth, useAuthFetch } from "../AuthContext";
import type { Department, DepartmentType } from "../AuthContext";

export type DepartmentFilterValue = "all" | string;

type UseDepartmentFilterOptions = {
  types?: DepartmentType[];
  defaultValue?: DepartmentFilterValue;
};

export function useDepartmentFilter(options: UseDepartmentFilterOptions = {}) {
  const { isManagement } = useAuth();
  const authFetch = useAuthFetch();
  const [departments, setDepartments] = useState<Department[]>([]);
  const [value, setValue] = useState<DepartmentFilterValue>(
    options.defaultValue || "all",
  );

  const typeKey = options.types?.join("|") || "";

  const loadDepartments = useCallback(async () => {
    if (!isManagement) {
      setDepartments([]);
      return;
    }
    const res = await authFetch(`${API_BASE_URL}/api/departments`);
    const data = await res.json().catch(() => []);
    setDepartments(Array.isArray(data) ? data : []);
  }, [authFetch, isManagement]);

  useEffect(() => {
    loadDepartments();
  }, [loadDepartments]);

  const filteredDepartments = useMemo(() => {
    const types = options.types || [];
    return departments
      .filter((department) => department.is_active !== false)
      .filter(
        (department) => types.length === 0 || types.includes(department.type),
      )
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [departments, typeKey]);

  useEffect(() => {
    if (
      value !== "all" &&
      !filteredDepartments.some((department) => String(department.id) === value)
    ) {
      setValue("all");
    }
    // When all is not allowed and no dept is selected yet, pick the first one
    if (
      !options.defaultValue &&
      value === "all" &&
      filteredDepartments.length > 0
    ) {
      // leave as "all" — caller decides via allowAll prop whether to force selection
    }
  }, [filteredDepartments, value]);

  return {
    enabled: isManagement,
    departments: filteredDepartments,
    value,
    setValue,
    queryValue: isManagement && value !== "all" ? value : "",
    selectedDepartment:
      filteredDepartments.find(
        (department) => String(department.id) === value,
      ) || null,
    reloadDepartments: loadDepartments,
  };
}

export function DepartmentFilter({
  departments,
  value,
  onChange,
  label = "Department",
  allLabel = "All Departments",
  className = "",
  compact = false,
  allowAll = true,
}: {
  departments: Department[];
  value: DepartmentFilterValue;
  onChange: (value: DepartmentFilterValue) => void;
  label?: string;
  allLabel?: string;
  className?: string;
  compact?: boolean;
  allowAll?: boolean;
}) {
  return (
    <label
      className={`flex items-center gap-2 rounded-xl border border-slate-200 bg-white shadow-sm ${
        compact ? "min-w-[190px] px-2.5 py-1.5" : "min-w-[230px] px-3 py-2"
      } ${className}`}
    >
      <span
        className={`flex shrink-0 items-center justify-center rounded-lg bg-blue-50 text-blue-600 ${
          compact ? "h-7 w-7" : "h-8 w-8"
        }`}
      >
        <Filter size={compact ? 13 : 15} />
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-[10px] font-extrabold uppercase tracking-wide text-slate-400">
          {label}
        </span>
        <select
          value={value}
          onChange={(event) => onChange(event.target.value)}
          className="mt-0.5 w-full bg-transparent text-xs font-extrabold text-slate-700 outline-none"
        >
          <option value="all" disabled={!allowAll} hidden={!allowAll}>
            {allowAll
              ? allLabel
              : departments.length > 0
                ? "Select department…"
                : "No departments"}
          </option>
          {departments.map((department) => (
            <option key={department.id} value={department.id}>
              {department.name} ({department.type})
            </option>
          ))}
        </select>
      </span>
    </label>
  );
}

export function DepartmentBadge({
  name,
  type,
  compact = false,
}: {
  name?: string | null;
  type?: string | null;
  compact?: boolean;
}) {
  if (!name) {
    return (
      <span
        className={`inline-flex max-w-full items-center gap-1 rounded-full bg-purple-50 px-2 py-1 font-extrabold uppercase text-purple-700 ring-1 ring-purple-100 ${
          compact ? "text-[9px]" : "text-[10px]"
        }`}
        title="Admin Department"
      >
        <Building2 size={compact ? 10 : 11} />
        <span className="truncate">Admin Department</span>
      </span>
    );
  }

  const typeTone =
    type === "selling"
      ? "bg-blue-50 text-blue-700 ring-blue-100"
      : type === "store"
        ? "bg-emerald-50 text-emerald-700 ring-emerald-100"
        : "bg-purple-50 text-purple-700 ring-purple-100";

  return (
    <span
      className={`inline-flex max-w-full items-center gap-1 rounded-full px-2 py-1 font-extrabold uppercase ring-1 ${typeTone} ${
        compact ? "text-[9px]" : "text-[10px]"
      }`}
      title={type ? `${name} / ${type}` : name}
    >
      <Building2 size={compact ? 10 : 11} />
      <span className="truncate">{name}</span>
    </span>
  );
}
