import { useState, useEffect, Fragment, type ReactElement } from "react";
import {
  Plus,
  X,
  Edit2,
  Trash2,
  Save,
  AlertCircle,
  Loader2,
  ChevronDown,
} from "lucide-react";
import { useAuth, useAuthFetch } from "../AuthContext";
import API_BASE_URL from "../config";

// ═══════════════════════════════════════════════════════════════════
// TYPES
// ═══════════════════════════════════════════════════════════════════

interface Unit {
  id: number;
  name: string;
  abbreviation?: string;
  is_active: boolean;
  created_at: string;
}

interface StockGroup {
  id: number;
  name: string;
  description?: string;
  is_active: boolean;
  created_at: string;
}

interface Brand {
  id: number;
  name: string;
  description?: string;
  is_active: boolean;
  created_at: string;
}

type TabType = "units" | "groups" | "brands";
type EditingType = Unit | StockGroup | Brand | null;

// ═══════════════════════════════════════════════════════════════════
// COMPONENTS
// ═══════════════════════════════════════════════════════════════════

export default function Others() {
  const [activeTab, setActiveTab] = useState<TabType>("units");
  const [units, setUnits] = useState<Unit[]>([]);
  const [groups, setGroups] = useState<StockGroup[]>([]);
  const [brands, setBrands] = useState<Brand[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  const [editingUnit, setEditingUnit] = useState<Unit | null>(null);
  const [editingGroup, setEditingGroup] = useState<StockGroup | null>(null);
  const [editingBrand, setEditingBrand] = useState<Brand | null>(null);

  const [showNewUnit, setShowNewUnit] = useState(false);
  const [showNewGroup, setShowNewGroup] = useState(false);
  const [showNewBrand, setShowNewBrand] = useState(false);

  const [newUnitName, setNewUnitName] = useState("");
  const [newUnitAbbr, setNewUnitAbbr] = useState("");
  const [newGroupName, setNewGroupName] = useState("");
  const [newGroupDesc, setNewGroupDesc] = useState("");
  const [newBrandName, setNewBrandName] = useState("");
  const [newBrandDesc, setNewBrandDesc] = useState("");

  const fetch_ = useAuthFetch();

  // ── Load data ─────────────────────────────────────────────────────
  useEffect(() => {
    loadData();
  }, []);

  async function loadData() {
    setLoading(true);
    setError("");
    try {
      const [unitsRes, groupsRes, brandsRes] = await Promise.all([
        fetch_(`${API_BASE_URL}/api/units`),
        fetch_(`${API_BASE_URL}/api/stock-groups`),
        fetch_(`${API_BASE_URL}/api/brands`),
      ]);

      if (unitsRes.ok) setUnits(await unitsRes.json());
      if (groupsRes.ok) setGroups(await groupsRes.json());
      if (brandsRes.ok) setBrands(await brandsRes.json());
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load data");
    } finally {
      setLoading(false);
    }
  }

  // ── Units ─────────────────────────────────────────────────────────
  async function addUnit() {
    if (!newUnitName.trim()) {
      setError("Unit name is required");
      return;
    }
    setError("");
    try {
      const res = await fetch_(`${API_BASE_URL}/api/units`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: newUnitName.trim(),
          abbreviation: newUnitAbbr.trim() || null,
        }),
      });

      if (!res.ok) {
        const data = await res.json();
        setError(data.error || "Failed to add unit");
        return;
      }

      const newUnit = await res.json();
      setUnits([...units, newUnit]);
      setSuccess("Unit added successfully");
      setNewUnitName("");
      setNewUnitAbbr("");
      setShowNewUnit(false);
      setTimeout(() => setSuccess(""), 2000);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to add unit");
    }
  }

  async function updateUnit(unit: Unit) {
    setError("");
    try {
      const res = await fetch_(`${API_BASE_URL}/api/units/${unit.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(unit),
      });

      if (!res.ok) {
        const data = await res.json();
        setError(data.error || "Failed to update unit");
        return;
      }

      setUnits(units.map((u) => (u.id === unit.id ? unit : u)));
      setEditingUnit(null);
      setSuccess("Unit updated successfully");
      setTimeout(() => setSuccess(""), 2000);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update unit");
    }
  }

  async function deleteUnit(id: number) {
    if (!confirm("Delete this unit?")) return;
    setError("");
    try {
      const res = await fetch_(`${API_BASE_URL}/api/units/${id}`, {
        method: "DELETE",
      });

      if (!res.ok) {
        const data = await res.json();
        setError(data.error || "Failed to delete unit");
        return;
      }

      setUnits(units.filter((u) => u.id !== id));
      setSuccess("Unit deleted successfully");
      setTimeout(() => setSuccess(""), 2000);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete unit");
    }
  }

  // ── Stock Groups ──────────────────────────────────────────────────
  async function addGroup() {
    if (!newGroupName.trim()) {
      setError("Stock group name is required");
      return;
    }
    setError("");
    try {
      const res = await fetch_(`${API_BASE_URL}/api/stock-groups`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: newGroupName.trim(),
          description: newGroupDesc.trim() || null,
        }),
      });

      if (!res.ok) {
        const data = await res.json();
        setError(data.error || "Failed to add stock group");
        return;
      }

      const newGroup = await res.json();
      setGroups([...groups, newGroup]);
      setSuccess("Stock group added successfully");
      setNewGroupName("");
      setNewGroupDesc("");
      setShowNewGroup(false);
      setTimeout(() => setSuccess(""), 2000);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to add stock group",
      );
    }
  }

  async function updateGroup(group: StockGroup) {
    setError("");
    try {
      const res = await fetch_(`${API_BASE_URL}/api/stock-groups/${group.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(group),
      });

      if (!res.ok) {
        const data = await res.json();
        setError(data.error || "Failed to update stock group");
        return;
      }

      setGroups(groups.map((g) => (g.id === group.id ? group : g)));
      setEditingGroup(null);
      setSuccess("Stock group updated successfully");
      setTimeout(() => setSuccess(""), 2000);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to update stock group",
      );
    }
  }

  async function deleteGroup(id: number) {
    if (!confirm("Delete this stock group?")) return;
    setError("");
    try {
      const res = await fetch_(`${API_BASE_URL}/api/stock-groups/${id}`, {
        method: "DELETE",
      });

      if (!res.ok) {
        const data = await res.json();
        setError(data.error || "Failed to delete stock group");
        return;
      }

      setGroups(groups.filter((g) => g.id !== id));
      setSuccess("Stock group deleted successfully");
      setTimeout(() => setSuccess(""), 2000);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Failed to delete stock group",
      );
    }
  }

  // ── Brands ────────────────────────────────────────────────────────
  async function addBrand() {
    if (!newBrandName.trim()) {
      setError("Brand name is required");
      return;
    }
    setError("");
    try {
      const res = await fetch_(`${API_BASE_URL}/api/brands`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: newBrandName.trim(),
          description: newBrandDesc.trim() || null,
        }),
      });

      if (!res.ok) {
        const data = await res.json();
        setError(data.error || "Failed to add brand");
        return;
      }

      const newBrand = await res.json();
      setBrands([...brands, newBrand]);
      setSuccess("Brand added successfully");
      setNewBrandName("");
      setNewBrandDesc("");
      setShowNewBrand(false);
      setTimeout(() => setSuccess(""), 2000);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to add brand");
    }
  }

  async function updateBrand(brand: Brand) {
    setError("");
    try {
      const res = await fetch_(`${API_BASE_URL}/api/brands/${brand.id}`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(brand),
      });

      if (!res.ok) {
        const data = await res.json();
        setError(data.error || "Failed to update brand");
        return;
      }

      setBrands(brands.map((b) => (b.id === brand.id ? brand : b)));
      setEditingBrand(null);
      setSuccess("Brand updated successfully");
      setTimeout(() => setSuccess(""), 2000);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to update brand");
    }
  }

  async function deleteBrand(id: number) {
    if (!confirm("Delete this brand?")) return;
    setError("");
    try {
      const res = await fetch_(`${API_BASE_URL}/api/brands/${id}`, {
        method: "DELETE",
      });

      if (!res.ok) {
        const data = await res.json();
        setError(data.error || "Failed to delete brand");
        return;
      }

      setBrands(brands.filter((b) => b.id !== id));
      setSuccess("Brand deleted successfully");
      setTimeout(() => setSuccess(""), 2000);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to delete brand");
    }
  }

  if (loading) {
    return (
      <div className="p-8 flex items-center justify-center min-h-screen">
        <div className="flex flex-col items-center gap-2">
          <Loader2 size={32} className="animate-spin text-blue-600" />
          <p className="text-slate-600 font-medium">Loading...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="p-8 max-w-6xl mx-auto">
      {/* Header */}
      <div className="mb-8">
        <h1 className="text-3xl font-bold text-slate-900 mb-1">Master Data</h1>
        <p className="text-slate-500">
          Manage Units of Measurement, Stock Groups, and Brands
        </p>
      </div>

      {/* Messages */}
      {error && (
        <div className="mb-4 p-4 bg-red-50 border border-red-200 rounded-lg flex gap-3 items-start">
          <AlertCircle
            size={20}
            className="text-red-600 flex-shrink-0 mt-0.5"
          />
          <p className="text-red-700">{error}</p>
        </div>
      )}

      {success && (
        <div className="mb-4 p-4 bg-green-50 border border-green-200 rounded-lg">
          <p className="text-green-700">{success}</p>
        </div>
      )}

      {/* Tabs */}
      <div className="flex gap-0 border-b border-slate-200 mb-6">
        {(["units", "groups", "brands"] as const).map((tab) => (
          <button
            key={tab}
            onClick={() => setActiveTab(tab)}
            className={`px-6 py-3 font-semibold text-sm transition-colors border-b-2 ${
              activeTab === tab
                ? "border-blue-600 text-blue-600 bg-blue-50"
                : "border-transparent text-slate-600 hover:text-slate-900"
            }`}
          >
            {tab === "units"
              ? "Units of Measurement"
              : tab === "groups"
                ? "Stock Groups"
                : "Brands"}
          </button>
        ))}
      </div>

      {/* Units Tab */}
      {activeTab === "units" && (
        <UnitsTab
          units={units}
          editingUnit={editingUnit}
          setEditingUnit={setEditingUnit}
          onUpdate={updateUnit}
          onDelete={deleteUnit}
          showNewUnit={showNewUnit}
          setShowNewUnit={setShowNewUnit}
          newUnitName={newUnitName}
          setNewUnitName={setNewUnitName}
          newUnitAbbr={newUnitAbbr}
          setNewUnitAbbr={setNewUnitAbbr}
          onAdd={addUnit}
        />
      )}

      {/* Stock Groups Tab */}
      {activeTab === "groups" && (
        <StockGroupsTab
          groups={groups}
          editingGroup={editingGroup}
          setEditingGroup={setEditingGroup}
          onUpdate={updateGroup}
          onDelete={deleteGroup}
          showNewGroup={showNewGroup}
          setShowNewGroup={setShowNewGroup}
          newGroupName={newGroupName}
          setNewGroupName={setNewGroupName}
          newGroupDesc={newGroupDesc}
          setNewGroupDesc={setNewGroupDesc}
          onAdd={addGroup}
        />
      )}

      {/* Brands Tab */}
      {activeTab === "brands" && (
        <BrandsTab
          brands={brands}
          editingBrand={editingBrand}
          setEditingBrand={setEditingBrand}
          onUpdate={updateBrand}
          onDelete={deleteBrand}
          showNewBrand={showNewBrand}
          setShowNewBrand={setShowNewBrand}
          newBrandName={newBrandName}
          setNewBrandName={setNewBrandName}
          newBrandDesc={newBrandDesc}
          setNewBrandDesc={setNewBrandDesc}
          onAdd={addBrand}
        />
      )}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════
// UNITS TAB
// ═══════════════════════════════════════════════════════════════════

interface UnitsTabProps {
  units: Unit[];
  editingUnit: Unit | null;
  setEditingUnit: (unit: Unit | null) => void;
  onUpdate: (unit: Unit) => void;
  onDelete: (id: number) => void;
  showNewUnit: boolean;
  setShowNewUnit: (show: boolean) => void;
  newUnitName: string;
  setNewUnitName: (name: string) => void;
  newUnitAbbr: string;
  setNewUnitAbbr: (abbr: string) => void;
  onAdd: () => void;
}

function UnitsTab(props: UnitsTabProps): ReactElement {
  return (
    <div>
      <div className="mb-6 flex justify-end">
        <button
          onClick={() => props.setShowNewUnit(!props.showNewUnit)}
          className="flex items-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors"
        >
          <Plus size={18} />
          Add Unit
        </button>
      </div>

      {props.showNewUnit && (
        <div className="mb-6 p-4 bg-blue-50 border border-blue-200 rounded-lg">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <input
              type="text"
              placeholder="Unit name (e.g., Pieces, Kilograms)"
              value={props.newUnitName}
              onChange={(e) => props.setNewUnitName(e.target.value)}
              className="px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            <input
              type="text"
              placeholder="Abbreviation (e.g., pcs, kg)"
              value={props.newUnitAbbr}
              onChange={(e) => props.setNewUnitAbbr(e.target.value)}
              className="px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>
          <div className="flex gap-2 mt-3">
            <button
              onClick={props.onAdd}
              className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors text-sm font-medium"
            >
              Save
            </button>
            <button
              onClick={() => props.setShowNewUnit(false)}
              className="px-4 py-2 bg-slate-200 text-slate-700 rounded-lg hover:bg-slate-300 transition-colors text-sm font-medium"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {props.units.length === 0 ? (
        <p className="text-center text-slate-500 py-8">No units added yet</p>
      ) : (
        <div className="space-y-2">
          {props.units.map((unit) => (
            <div
              key={unit.id}
              className="p-4 bg-white border border-slate-200 rounded-lg hover:shadow-sm transition-shadow"
            >
              {props.editingUnit?.id === unit.id ? (
                <div className="space-y-3">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <input
                      type="text"
                      value={props.editingUnit.name}
                      onChange={(e) =>
                        props.setEditingUnit({
                          ...props.editingUnit,
                          name: e.target.value,
                        })
                      }
                      className="px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                    <input
                      type="text"
                      value={props.editingUnit.abbreviation || ""}
                      onChange={(e) =>
                        props.setEditingUnit({
                          ...props.editingUnit,
                          abbreviation: e.target.value,
                        })
                      }
                      className="px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                  <div className="flex gap-2">
                    <button
                      onClick={() => props.onUpdate(props.editingUnit!)}
                      className="px-3 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors text-sm font-medium flex items-center gap-1"
                    >
                      <Save size={16} />
                      Save
                    </button>
                    <button
                      onClick={() => props.setEditingUnit(null)}
                      className="px-3 py-2 bg-slate-200 text-slate-700 rounded-lg hover:bg-slate-300 transition-colors text-sm font-medium"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex items-center justify-between">
                  <div>
                    <p className="font-semibold text-slate-900">{unit.name}</p>
                    {unit.abbreviation && (
                      <p className="text-sm text-slate-500">
                        ({unit.abbreviation})
                      </p>
                    )}
                  </div>
                  <div className="flex gap-2">
                    <button
                      onClick={() => props.setEditingUnit(unit)}
                      className="p-2 text-blue-600 hover:bg-blue-50 rounded-lg transition-colors"
                    >
                      <Edit2 size={18} />
                    </button>
                    <button
                      onClick={() => props.onDelete(unit.id)}
                      className="p-2 text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                    >
                      <Trash2 size={18} />
                    </button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════
// STOCK GROUPS TAB
// ═══════════════════════════════════════════════════════════════════

interface StockGroupsTabProps {
  groups: StockGroup[];
  editingGroup: StockGroup | null;
  setEditingGroup: (group: StockGroup | null) => void;
  onUpdate: (group: StockGroup) => void;
  onDelete: (id: number) => void;
  showNewGroup: boolean;
  setShowNewGroup: (show: boolean) => void;
  newGroupName: string;
  setNewGroupName: (name: string) => void;
  newGroupDesc: string;
  setNewGroupDesc: (desc: string) => void;
  onAdd: () => void;
}

function StockGroupsTab(props: StockGroupsTabProps): ReactElement {
  return (
    <div>
      <div className="mb-6 flex justify-end">
        <button
          onClick={() => props.setShowNewGroup(!props.showNewGroup)}
          className="flex items-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors"
        >
          <Plus size={18} />
          Add Stock Group
        </button>
      </div>

      {props.showNewGroup && (
        <div className="mb-6 p-4 bg-blue-50 border border-blue-200 rounded-lg">
          <div className="space-y-3">
            <input
              type="text"
              placeholder="Group name (e.g., Engine Parts, Accessories)"
              value={props.newGroupName}
              onChange={(e) => props.setNewGroupName(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            <textarea
              placeholder="Description (optional)"
              value={props.newGroupDesc}
              onChange={(e) => props.setNewGroupDesc(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 resize-none"
              rows={2}
            />
          </div>
          <div className="flex gap-2 mt-3">
            <button
              onClick={props.onAdd}
              className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors text-sm font-medium"
            >
              Save
            </button>
            <button
              onClick={() => props.setShowNewGroup(false)}
              className="px-4 py-2 bg-slate-200 text-slate-700 rounded-lg hover:bg-slate-300 transition-colors text-sm font-medium"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {props.groups.length === 0 ? (
        <p className="text-center text-slate-500 py-8">
          No stock groups added yet
        </p>
      ) : (
        <div className="space-y-2">
          {props.groups.map((group) => (
            <div
              key={group.id}
              className="p-4 bg-white border border-slate-200 rounded-lg hover:shadow-sm transition-shadow"
            >
              {props.editingGroup?.id === group.id ? (
                <div className="space-y-3">
                  <input
                    type="text"
                    value={props.editingGroup.name}
                    onChange={(e) =>
                      props.setEditingGroup({
                        ...props.editingGroup,
                        name: e.target.value,
                      })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                  <textarea
                    value={props.editingGroup.description || ""}
                    onChange={(e) =>
                      props.setEditingGroup({
                        ...props.editingGroup,
                        description: e.target.value,
                      })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 resize-none"
                    rows={2}
                  />
                  <div className="flex gap-2">
                    <button
                      onClick={() => props.onUpdate(props.editingGroup!)}
                      className="px-3 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors text-sm font-medium flex items-center gap-1"
                    >
                      <Save size={16} />
                      Save
                    </button>
                    <button
                      onClick={() => props.setEditingGroup(null)}
                      className="px-3 py-2 bg-slate-200 text-slate-700 rounded-lg hover:bg-slate-300 transition-colors text-sm font-medium"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex items-center justify-between">
                  <div>
                    <p className="font-semibold text-slate-900">{group.name}</p>
                    {group.description && (
                      <p className="text-sm text-slate-500">
                        {group.description}
                      </p>
                    )}
                  </div>
                  <div className="flex gap-2">
                    <button
                      onClick={() => props.setEditingGroup(group)}
                      className="p-2 text-blue-600 hover:bg-blue-50 rounded-lg transition-colors"
                    >
                      <Edit2 size={18} />
                    </button>
                    <button
                      onClick={() => props.onDelete(group.id)}
                      className="p-2 text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                    >
                      <Trash2 size={18} />
                    </button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

// ═══════════════════════════════════════════════════════════════════
// BRANDS TAB
// ═══════════════════════════════════════════════════════════════════

interface BrandsTabProps {
  brands: Brand[];
  editingBrand: Brand | null;
  setEditingBrand: (brand: Brand | null) => void;
  onUpdate: (brand: Brand) => void;
  onDelete: (id: number) => void;
  showNewBrand: boolean;
  setShowNewBrand: (show: boolean) => void;
  newBrandName: string;
  setNewBrandName: (name: string) => void;
  newBrandDesc: string;
  setNewBrandDesc: (desc: string) => void;
  onAdd: () => void;
}

function BrandsTab(props: BrandsTabProps): ReactElement {
  return (
    <div>
      <div className="mb-6 flex justify-end">
        <button
          onClick={() => props.setShowNewBrand(!props.showNewBrand)}
          className="flex items-center gap-2 px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors"
        >
          <Plus size={18} />
          Add Brand
        </button>
      </div>

      {props.showNewBrand && (
        <div className="mb-6 p-4 bg-blue-50 border border-blue-200 rounded-lg">
          <div className="space-y-3">
            <input
              type="text"
              placeholder="Brand name (e.g., Toyota, Cummins)"
              value={props.newBrandName}
              onChange={(e) => props.setNewBrandName(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
            <textarea
              placeholder="Description (optional)"
              value={props.newBrandDesc}
              onChange={(e) => props.setNewBrandDesc(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 resize-none"
              rows={2}
            />
          </div>
          <div className="flex gap-2 mt-3">
            <button
              onClick={props.onAdd}
              className="px-4 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors text-sm font-medium"
            >
              Save
            </button>
            <button
              onClick={() => props.setShowNewBrand(false)}
              className="px-4 py-2 bg-slate-200 text-slate-700 rounded-lg hover:bg-slate-300 transition-colors text-sm font-medium"
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {props.brands.length === 0 ? (
        <p className="text-center text-slate-500 py-8">No brands added yet</p>
      ) : (
        <div className="space-y-2">
          {props.brands.map((brand) => (
            <div
              key={brand.id}
              className="p-4 bg-white border border-slate-200 rounded-lg hover:shadow-sm transition-shadow"
            >
              {props.editingBrand?.id === brand.id ? (
                <div className="space-y-3">
                  <input
                    type="text"
                    value={props.editingBrand.name}
                    onChange={(e) =>
                      props.setEditingBrand({
                        ...props.editingBrand,
                        name: e.target.value,
                      })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                  <textarea
                    value={props.editingBrand.description || ""}
                    onChange={(e) =>
                      props.setEditingBrand({
                        ...props.editingBrand,
                        description: e.target.value,
                      })
                    }
                    className="w-full px-3 py-2 border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-500 resize-none"
                    rows={2}
                  />
                  <div className="flex gap-2">
                    <button
                      onClick={() => props.onUpdate(props.editingBrand!)}
                      className="px-3 py-2 bg-blue-600 text-white rounded-lg hover:bg-blue-700 transition-colors text-sm font-medium flex items-center gap-1"
                    >
                      <Save size={16} />
                      Save
                    </button>
                    <button
                      onClick={() => props.setEditingBrand(null)}
                      className="px-3 py-2 bg-slate-200 text-slate-700 rounded-lg hover:bg-slate-300 transition-colors text-sm font-medium"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : (
                <div className="flex items-center justify-between">
                  <div>
                    <p className="font-semibold text-slate-900">{brand.name}</p>
                    {brand.description && (
                      <p className="text-sm text-slate-500">
                        {brand.description}
                      </p>
                    )}
                  </div>
                  <div className="flex gap-2">
                    <button
                      onClick={() => props.setEditingBrand(brand)}
                      className="p-2 text-blue-600 hover:bg-blue-50 rounded-lg transition-colors"
                    >
                      <Edit2 size={18} />
                    </button>
                    <button
                      onClick={() => props.onDelete(brand.id)}
                      className="p-2 text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                    >
                      <Trash2 size={18} />
                    </button>
                  </div>
                </div>
              )}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
