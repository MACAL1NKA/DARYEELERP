// ================================================================
// DARYEEL ERP — Backend Server
// ================================================================
require("dotenv").config();
const express = require("express");
const cors = require("cors");
const bcrypt = require("bcrypt");
const jwt = require("jsonwebtoken");
const pool = require("./db");

const JWT_SECRET =
  process.env.JWT_SECRET || "daryeel-erp-secret-key-change-in-prod";
if (!JWT_SECRET) {
  console.error("JWT_SECRET is missing");
}
const SALT_ROUNDS = 10;

const app = express();
app.use(cors());
app.use(express.json());

app.get("/", (req, res) => {
  res.status(200).send("Daryeel ERP Backend Running");
});

app.get("/api/health", (req, res) => {
  res.json({
    status: "ok",
    message: "Daryeel ERP API is live",
  });
});

// ================================================================
// AUTH MIDDLEWARE
// ================================================================
function requireAuth(req, res, next) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith("Bearer "))
    return res.status(401).json({ error: "No token — please log in" });
  try {
    const decoded = jwt.verify(header.split(" ")[1], JWT_SECRET);
    req.user = decoded;
    // Helper: true for admin users and management-department managers.
    req.isManagement =
      decoded.role === "admin" ||
      (decoded.department_type === "management" && decoded.role === "manager");
    next();
  } catch {
    return res.status(401).json({ error: "Token invalid or expired" });
  }
}

function canManageSystem(user) {
  return (
    user?.role === "admin" ||
    (user?.department_type === "management" && user?.role === "manager")
  );
}

function requireAdmin(req, res, next) {
  if (!canManageSystem(req.user))
    return res.status(403).json({ error: "Admin access required" });
  next();
}

let departmentLocationTableReady = false;

async function ensureDepartmentLocationTable(db = pool) {
  if (departmentLocationTableReady) return;
  await db.query(`
    CREATE TABLE IF NOT EXISTS department_locations (
      department_id INTEGER NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
      location_id INTEGER NOT NULL REFERENCES locations(id) ON DELETE CASCADE,
      is_primary BOOLEAN DEFAULT false,
      created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
      PRIMARY KEY (department_id, location_id)
    )
  `);
  await db.query(`
    INSERT INTO department_locations (department_id, location_id, is_primary)
    SELECT id, location_id, true
    FROM departments
    WHERE location_id IS NOT NULL
    ON CONFLICT (department_id, location_id) DO NOTHING
  `);
  await db.query(`
    CREATE INDEX IF NOT EXISTS idx_department_locations_location
    ON department_locations(location_id)
  `);
  departmentLocationTableReady = true;
}

async function getDepartmentLocationRows(db, departmentId) {
  if (!departmentId) return [];
  await ensureDepartmentLocationTable(db);
  const { rows } = await db.query(
    `SELECT
       dl.location_id AS id,
       l.name,
       l.type,
       l.address,
       l.is_active,
       dl.is_primary
     FROM department_locations dl
     JOIN locations l ON l.id = dl.location_id
     WHERE dl.department_id = $1
     ORDER BY dl.is_primary DESC, l.name ASC`,
    [departmentId],
  );
  return rows;
}

async function syncDepartmentLocations(db, departmentId, locationIds = []) {
  await ensureDepartmentLocationTable(db);
  const ids = Array.from(
    new Set(
      (Array.isArray(locationIds) ? locationIds : [locationIds])
        .map((id) => Number(id))
        .filter((id) => Number.isInteger(id) && id > 0),
    ),
  );
  const primaryLocationId = ids[0] || null;

  if (ids.length) {
    const valid = await db.query(
      "SELECT id FROM locations WHERE id = ANY($1::int[]) AND is_active = true",
      [ids],
    );
    if (valid.rows.length !== ids.length) {
      throw httpError(400, "One or more selected locations are invalid");
    }
  }

  await db.query("DELETE FROM department_locations WHERE department_id = $1", [
    departmentId,
  ]);
  for (const [index, locationId] of ids.entries()) {
    await db.query(
      `INSERT INTO department_locations (department_id, location_id, is_primary)
       VALUES ($1, $2, $3)`,
      [departmentId, locationId, index === 0],
    );
  }
  await db.query("UPDATE departments SET location_id = $1 WHERE id = $2", [
    primaryLocationId,
    departmentId,
  ]);
  return primaryLocationId;
}

async function getDepartmentContext(db, departmentId) {
  if (!departmentId) return null;
  const { rows } = await db.query(
    `SELECT d.id, d.name, d.type, d.location_id, d.is_active
     FROM departments d
     WHERE d.id = $1`,
    [departmentId],
  );
  if (!rows[0]) return null;
  const department = rows[0];
  const locations = await getDepartmentLocationRows(db, departmentId);
  const primary = locations[0] || null;
  return {
    ...department,
    location_id: primary?.id ?? department.location_id,
    location_name: primary?.name ?? null,
    location_type: primary?.type ?? null,
    location_ids: locations.map((location) => Number(location.id)),
    locations,
  };
}

async function getAdminActionDepartment(db, options = {}) {
  const { requireLocation = false, allowedTypes = [] } = options;
  await ensureDepartmentLocationTable(db);

  const values = [];
  const conditions = ["d.is_active = true"];
  const joins = [];
  const orderParts = [];

  if (requireLocation) {
    joins.push(`
      JOIN department_locations dl ON dl.department_id = d.id
      JOIN locations l ON l.id = dl.location_id AND l.is_active = true
    `);
    orderParts.push("dl.is_primary DESC");
  }

  if (allowedTypes.length) {
    values.push(allowedTypes);
    conditions.push(`d.type = ANY($${values.length}::text[])`);
    orderParts.push(`array_position($${values.length}::text[], d.type)`);
  } else {
    orderParts.push("CASE WHEN d.type = 'management' THEN 0 ELSE 1 END");
  }

  const { rows } = await db.query(
    `SELECT d.id
     FROM departments d
     ${joins.join("\n")}
     WHERE ${conditions.join(" AND ")}
     ORDER BY ${orderParts.join(", ")}, d.name ASC
     LIMIT 1`,
    values,
  );

  return rows[0] ? getDepartmentContext(db, rows[0].id) : null;
}

async function requireUserDepartment(db, req, options = {}) {
  const { requireLocation = false, allowedTypes = [] } = options;
  const resolveAdminFallback = () =>
    req.user?.role === "admin" ? getAdminActionDepartment(db, options) : null;

  if (!req.user?.department_id) {
    const adminDepartment = await resolveAdminFallback();
    if (adminDepartment) return adminDepartment;
    throw httpError(403, "User must be assigned to a department");
  }
  const department = await getDepartmentContext(db, req.user.department_id);
  if (!department || department.is_active === false) {
    const adminDepartment = await resolveAdminFallback();
    if (adminDepartment) return adminDepartment;
    throw httpError(403, "User department is inactive or missing");
  }
  if (allowedTypes.length && !allowedTypes.includes(department.type)) {
    const adminDepartment = await resolveAdminFallback();
    if (adminDepartment) return adminDepartment;
    throw httpError(
      403,
      `This action is only allowed for ${allowedTypes.join("/")} departments`,
    );
  }
  if (requireLocation && !department.location_ids?.length) {
    const adminDepartment = await resolveAdminFallback();
    if (adminDepartment) return adminDepartment;
    throw httpError(
      409,
      "Department must be linked to at least one stock location",
    );
  }
  return department;
}

async function scopedLocationIds(db, req) {
  if (req.isManagement) return null;
  const department = await requireUserDepartment(db, req, {
    requireLocation: true,
  });
  return department.location_ids;
}

async function scopedLocationId(db, req) {
  const locationIds = await scopedLocationIds(db, req);
  return locationIds ? Number(locationIds[0]) : null;
}

async function assertDepartmentLocationAccess(db, req, locationId, message) {
  if (req.isManagement) return;
  const locationIds = await scopedLocationIds(db, req);
  if (!locationIds.includes(Number(locationId))) {
    throw httpError(403, message || "Location belongs to another department");
  }
}

const SALES_DEPARTMENT_TYPES = ["selling", "store"];
const SALES_RETURN_MODULE = "sales_returns";
const SALES_RETURN_DEFAULT_PERMISSIONS = {
  admin: true,
  manager: true,
  accountant: false,
  cashier: true,
  staff: false,
  store: false,
};

function requireSalesPostingRole(req) {
  if (
    !["admin", "manager", "cashier", "staff", "store"].includes(
      req.user?.role,
    )
  ) {
    throw httpError(403, "Only sales staff can post sales documents");
  }
}

function requireCashierApprovalRole(req) {
  if (!["admin", "manager", "cashier", "store"].includes(req.user?.role)) {
    throw httpError(
      403,
      "Only cashiers or management can approve received cash",
    );
  }
}

async function canUseModulePermission(db, req, module, defaultPermissions) {
  const role = req.user?.role;
  if (role === "admin") return true;
  if (!role) return false;

  try {
    const overrideRes = await db.query(
      "SELECT can_access FROM user_permissions WHERE user_id = $1 AND module = $2",
      [req.user.id, module],
    );
    if (overrideRes.rows.length) return Boolean(overrideRes.rows[0].can_access);
  } catch (err) {
    if (err.code !== "42P01") throw err;
  }

  const permissions = await getAppSetting(db, "permissions", null);
  const configured = permissions?.[role]?.[module];
  if (typeof configured === "boolean") return configured;
  return Boolean(defaultPermissions[role]);
}

async function requireSalesReturnPermission(db, req) {
  const allowed = await canUseModulePermission(
    db,
    req,
    SALES_RETURN_MODULE,
    SALES_RETURN_DEFAULT_PERMISSIONS,
  );
  if (!allowed) {
    throw httpError(403, "You do not have permission to post sales returns");
  }
}

async function assertRoleFitsDepartment(db, role, departmentId) {
  const department = await getDepartmentContext(db, departmentId);
  if (!department) throw httpError(400, "Department not found");
  const allowed = {
    management: ["admin", "manager"],
    selling: ["cashier", "staff", "accountant"],
    store: ["store"],
  }[department.type] || ["staff"];
  if (!allowed.includes(role)) {
    throw httpError(
      400,
      `Role ${role} is not valid for ${department.name}. Allowed: ${allowed.join(", ")}`,
    );
  }
}

// ================================================================
// ACTIVITY LOGGER
// ================================================================
async function resolveActivityDepartmentId(departmentId, userId) {
  if (departmentId) return departmentId;
  if (!userId) return null;

  const { rows } = await pool.query(
    `SELECT u.department_id, u.role, d.type AS department_type
     FROM users u
     LEFT JOIN departments d ON d.id = u.department_id
     WHERE u.id = $1`,
    [userId],
  );

  const user = rows[0];
  if (!user) return null;
  if (user.department_id) return user.department_id;

  if (user.role === "admin" || user.department_type === "management") {
    const adminDepartment = await getAdminActionDepartment(pool);
    return adminDepartment?.id || null;
  }

  return null;
}

async function backfillAdminActivityDepartments() {
  await pool.query(`
    UPDATE activity_log al
    SET department_id = fallback.id
    FROM (
      SELECT d.id
      FROM departments d
      WHERE d.is_active = true
      ORDER BY
        CASE WHEN d.type = 'management' THEN 0 ELSE 1 END,
        CASE WHEN LOWER(d.name) LIKE '%admin%' THEN 0 ELSE 1 END,
        d.name ASC
      LIMIT 1
    ) fallback
    WHERE al.department_id IS NULL
      AND fallback.id IS NOT NULL
  `);
}

async function logActivity({
  userId,
  username,
  fullName,
  action,
  module,
  reference,
  description,
  amount,
  ip,
  departmentId,
}) {
  try {
    const resolvedDepartmentId = await resolveActivityDepartmentId(
      departmentId,
      userId,
    );
    await pool.query(
      `INSERT INTO activity_log 
       (user_id, username, full_name, action, module, reference, description, amount, ip_address, department_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
      [
        userId || null,
        username,
        fullName,
        action,
        module,
        reference || null,
        description || null,
        amount || null,
        ip || null,
        resolvedDepartmentId || null,
      ],
    );
  } catch (err) {
    console.error("Activity log error (non-fatal):", err.message);
  }
}

// ================================================================
// AUTH ROUTES
// ================================================================

app.post("/api/auth/login", async (req, res) => {
  const { username, password } = req.body;
  if (!username || !password)
    return res
      .status(400)
      .json({ error: "Username and password are required" });

  try {
    const result = await pool.query(
      `SELECT u.*, d.name as department_name, d.type as department_type, d.location_id as dept_location_id 
       FROM users u
       LEFT JOIN departments d ON u.department_id = d.id
       WHERE u.username = $1 AND u.is_active = true`,
      [username.toLowerCase().trim()],
    );

    if (result.rows.length === 0)
      return res.status(401).json({ error: "Invalid username or password" });
    const user = result.rows[0];

    const match = await bcrypt.compare(password, user.password_hash);
    if (!match)
      return res.status(401).json({ error: "Invalid username or password" });

    const department = user.department_id
      ? await getDepartmentContext(pool, user.department_id)
      : null;

    await pool.query("UPDATE users SET last_login = NOW() WHERE id = $1", [
      user.id,
    ]);

    const token = jwt.sign(
      {
        id: user.id,
        username: user.username,
        full_name: user.full_name,
        role: user.role,
        department_id: user.department_id,
        department_type: department?.type || user.department_type,
      },
      JWT_SECRET,
      { expiresIn: "12h" },
    );

    await logActivity({
      userId: user.id,
      username: user.username,
      fullName: user.full_name,
      departmentId: user.department_id,
      action: "LOGIN",
      module: "auth",
      description: `${user.full_name} logged in`,
      ip: req.ip,
    });

    res.json({
      token,
      user: {
        id: user.id,
        username: user.username,
        full_name: user.full_name,
        role: user.role,
        department_id: user.department_id,
        department,
      },
    });
  } catch (err) {
    console.error("Login error:", err.message);
    res.status(500).json({ error: "Server error during login" });
  }
});

app.post("/api/auth/logout", requireAuth, async (req, res) => {
  await logActivity({
    userId: req.user.id,
    username: req.user.username,
    fullName: req.user.full_name,
    departmentId: req.user.department_id,
    action: "LOGOUT",
    module: "auth",
    description: `${req.user.full_name} logged out`,
    ip: req.ip,
  });
  res.json({ message: "Logged out" });
});

app.get("/api/auth/me", requireAuth, async (req, res) => {
  try {
    const result = await pool.query(
      `SELECT u.id, u.username, u.full_name, u.role, u.department_id, 
              d.name as department_name, d.type as department_type, d.location_id as dept_location_id
       FROM users u
       LEFT JOIN departments d ON u.department_id = d.id
       WHERE u.id = $1`,
      [req.user.id],
    );
    if (!result.rows.length)
      return res.status(404).json({ error: "User not found" });
    const u = result.rows[0];
    const department = u.department_id
      ? await getDepartmentContext(pool, u.department_id)
      : null;

    res.json({
      user: {
        id: u.id,
        username: u.username,
        full_name: u.full_name,
        role: u.role,
        department_id: u.department_id,
        department,
      },
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ================================================================
// DEPARTMENTS (Admin only)
// ================================================================

app.get("/api/departments", requireAuth, requireAdmin, async (req, res) => {
  try {
    await ensureDepartmentLocationTable(pool);
    const r = await pool.query(`
      SELECT d.*
      FROM departments d
      ORDER BY d.name ASC
    `);
    const departments = await Promise.all(
      r.rows.map((department) => getDepartmentContext(pool, department.id)),
    );
    res.json(departments);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/departments", requireAuth, requireAdmin, async (req, res) => {
  const { name, type, location_id, location_ids } = req.body;
  if (!name || !type)
    return res.status(400).json({ error: "name and type are required" });
  if (!["selling", "store", "management"].includes(type)) {
    return res
      .status(400)
      .json({ error: "type must be selling, store, or management" });
  }
  const selectedLocationIds = Array.isArray(location_ids)
    ? location_ids
    : location_id
      ? [location_id]
      : [];
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const primaryLocationId = selectedLocationIds[0] || null;
    const r = await client.query(
      `INSERT INTO departments (name, type, location_id) VALUES ($1,$2,$3) 
       RETURNING *`,
      [name.trim(), type, primaryLocationId],
    );
    await syncDepartmentLocations(client, r.rows[0].id, selectedLocationIds);
    await logActivity({
      userId: req.user.id,
      username: req.user.username,
      fullName: req.user.full_name,
      departmentId: req.user.department_id,
      action: "CREATE_DEPT",
      module: "admin",
      description: `Created department: ${name}`,
      ip: req.ip,
    });
    await client.query("COMMIT");
    res.status(201).json(await getDepartmentContext(pool, r.rows[0].id));
  } catch (err) {
    await client.query("ROLLBACK");
    if (err.code === "23505")
      return res.status(409).json({ error: "Department name already exists" });
    const status = err.status || 500;
    res.status(status).json({ error: err.message });
  } finally {
    client.release();
  }
});

app.put("/api/departments/:id", requireAuth, requireAdmin, async (req, res) => {
  const { id } = req.params;
  const { name, type, location_id, location_ids, is_active } = req.body;
  const selectedLocationIds =
    location_ids !== undefined
      ? Array.isArray(location_ids)
        ? location_ids
        : []
      : location_id !== undefined
        ? location_id
          ? [location_id]
          : []
        : undefined;
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const sets = [],
      vals = [];
    if (name !== undefined) {
      vals.push(name);
      sets.push(`name=$${vals.length}`);
    }
    if (type !== undefined) {
      vals.push(type);
      sets.push(`type=$${vals.length}`);
    }
    if (is_active !== undefined) {
      vals.push(is_active);
      sets.push(`is_active=$${vals.length}`);
    }
    if (!sets.length && selectedLocationIds === undefined) {
      await client.query("ROLLBACK");
      return res.status(400).json({ error: "Nothing to update" });
    }

    let r;
    if (sets.length) {
      vals.push(id);
      r = await client.query(
        `UPDATE departments SET ${sets.join(",")} WHERE id=$${vals.length} RETURNING *`,
        vals,
      );
    } else {
      r = await client.query("SELECT * FROM departments WHERE id = $1", [id]);
    }
    if (!r.rows.length) {
      await client.query("ROLLBACK");
      return res.status(404).json({ error: "Department not found" });
    }
    if (selectedLocationIds !== undefined) {
      await syncDepartmentLocations(client, id, selectedLocationIds);
    }
    await client.query("COMMIT");
    res.json(await getDepartmentContext(pool, id));
  } catch (err) {
    await client.query("ROLLBACK");
    const status = err.status || 500;
    res.status(status).json({ error: err.message });
  } finally {
    client.release();
  }
});

app.delete(
  "/api/departments/:id",
  requireAuth,
  requireAdmin,
  async (req, res) => {
    const { id } = req.params;
    try {
      // Check if users are still assigned
      const usersCheck = await pool.query(
        "SELECT COUNT(*) FROM users WHERE department_id = $1",
        [id],
      );
      if (Number(usersCheck.rows[0].count) > 0) {
        return res.status(400).json({
          error:
            "Cannot delete department with assigned staff. Reassign them first.",
        });
      }
      await pool.query("DELETE FROM departments WHERE id = $1", [id]);
      res.json({ message: "Department deleted" });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },
);

// ================================================================
// USER MANAGEMENT (Admin only)
// ================================================================

app.get("/api/users", requireAuth, requireAdmin, async (req, res) => {
  try {
    const r = await pool.query(`
      SELECT u.id, u.username, u.full_name, u.role, u.is_active, u.created_at, u.last_login, 
             u.department_id, d.name as department_name, d.type as department_type
      FROM users u
      LEFT JOIN departments d ON u.department_id = d.id
      ORDER BY u.full_name ASC
    `);
    res.json(r.rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/users", requireAuth, requireAdmin, async (req, res) => {
  const { username, full_name, password, role, department_id } = req.body;
  if (!username || !full_name || !password || !department_id)
    return res.status(400).json({
      error: "username, full_name, password, and department_id are required",
    });
  try {
    await assertRoleFitsDepartment(pool, role || "staff", department_id);
    const hash = await bcrypt.hash(password, SALT_ROUNDS);
    const r = await pool.query(
      `INSERT INTO users (username, full_name, password_hash, role, department_id)
       VALUES ($1,$2,$3,$4,$5) RETURNING id,username,full_name,role,is_active,created_at,department_id`,
      [
        username.toLowerCase().trim(),
        full_name.trim(),
        hash,
        role || "staff",
        department_id,
      ],
    );
    await logActivity({
      userId: req.user.id,
      username: req.user.username,
      fullName: req.user.full_name,
      departmentId: req.user.department_id,
      action: "CREATE_USER",
      module: "admin",
      description: `Created user: ${full_name}`,
      ip: req.ip,
    });
    res.status(201).json(r.rows[0]);
  } catch (err) {
    if (err.code === "23505")
      return res.status(409).json({ error: "Username already exists" });
    const status = err.status || 500;
    res.status(status).json({ error: err.message });
  }
});

app.put("/api/users/:id", requireAuth, requireAdmin, async (req, res) => {
  const { id } = req.params;
  const { full_name, role, is_active, password, department_id } = req.body;
  try {
    const sets = [],
      vals = [];
    if (full_name !== undefined) {
      vals.push(full_name);
      sets.push(`full_name=$${vals.length}`);
    }
    if (role !== undefined) {
      vals.push(role);
      sets.push(`role=$${vals.length}`);
    }
    if (is_active !== undefined) {
      vals.push(is_active);
      sets.push(`is_active=$${vals.length}`);
    }
    if (department_id !== undefined) {
      vals.push(department_id);
      sets.push(`department_id=$${vals.length}`);
    }
    if (role !== undefined || department_id !== undefined) {
      const currentRes = await pool.query(
        "SELECT role, department_id FROM users WHERE id = $1",
        [id],
      );
      if (!currentRes.rows.length)
        return res.status(404).json({ error: "User not found" });
      await assertRoleFitsDepartment(
        pool,
        role !== undefined ? role : currentRes.rows[0].role,
        department_id !== undefined
          ? department_id
          : currentRes.rows[0].department_id,
      );
    }
    if (password?.trim()) {
      const h = await bcrypt.hash(password, SALT_ROUNDS);
      vals.push(h);
      sets.push(`password_hash=$${vals.length}`);
    }
    if (!sets.length)
      return res.status(400).json({ error: "Nothing to update" });
    vals.push(id);
    const r = await pool.query(
      `UPDATE users SET ${sets.join(",")} WHERE id=$${vals.length} RETURNING id,username,full_name,role,is_active,department_id`,
      vals,
    );
    if (!r.rows.length)
      return res.status(404).json({ error: "User not found" });
    res.json(r.rows[0]);
  } catch (err) {
    const status = err.status || 500;
    res.status(status).json({ error: err.message });
  }
});

app.delete("/api/users/:id", requireAuth, requireAdmin, async (req, res) => {
  const { id } = req.params;
  if (Number(id) === req.user.id)
    return res
      .status(400)
      .json({ error: "Cannot deactivate your own account" });
  try {
    await pool.query("UPDATE users SET is_active=false WHERE id=$1", [id]);
    res.json({ message: "User deactivated" });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ================================================================
// ACTIVITY LOG (Admin/Manager only)
// ================================================================

app.get("/api/activity-log", requireAuth, requireAdmin, async (req, res) => {
  const {
    user_id,
    module,
    action,
    department_id,
    from,
    to,
    limit = 200,
  } = req.query;
  try {
    await backfillAdminActivityDepartments();

    const conds = [],
      vals = [];

    // If user is not management, force scope to their department
    if (!req.isManagement && req.user.department_id) {
      vals.push(req.user.department_id);
      conds.push(`al.department_id = $${vals.length}`);
    } else if (department_id && department_id !== "all") {
      vals.push(department_id);
      conds.push(`al.department_id = $${vals.length}`);
    }

    if (user_id) {
      vals.push(user_id);
      conds.push(`al.user_id=$${vals.length}`);
    }
    if (module) {
      vals.push(module);
      conds.push(`al.module=$${vals.length}`);
    }
    if (action) {
      vals.push(action);
      conds.push(`al.action=$${vals.length}`);
    }
    if (from) {
      vals.push(from);
      conds.push(`al.created_at::date>=$${vals.length}`);
    }
    if (to) {
      vals.push(to);
      conds.push(`al.created_at::date<=$${vals.length}`);
    }

    let q = `
      SELECT al.*, d.name as department_name, d.type as department_type 
      FROM activity_log al
      LEFT JOIN departments d ON al.department_id = d.id
    `;
    if (conds.length) q += ` WHERE ${conds.join(" AND ")}`;
    q += ` ORDER BY al.created_at DESC LIMIT ${Math.min(Number(limit), 1000)}`;

    res.json((await pool.query(q, vals)).rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ================================================================
// PAYMENT METHODS (Admin managed, cashier consumed)
// ================================================================

const DEFAULT_PAYMENT_METHODS = [
  {
    method_key: "zaad_slsh",
    display_name: "Zaad SLSH",
    kind: "mobile_money",
    currency: "SLSH",
    account_name: "Mobile Money - Zaad SLSH",
    sort_order: 10,
  },
  {
    method_key: "zaad_usd",
    display_name: "Zaad Dollar",
    kind: "mobile_money",
    currency: "USD",
    account_name: "Mobile Money - Zaad USD",
    sort_order: 20,
  },
  {
    method_key: "edahab_slsh",
    display_name: "eDahab SLSH",
    kind: "mobile_money",
    currency: "SLSH",
    account_name: "Mobile Money - eDahab SLSH",
    sort_order: 30,
  },
  {
    method_key: "edahab_usd",
    display_name: "eDahab Dollar",
    kind: "mobile_money",
    currency: "USD",
    account_name: "Mobile Money - eDahab USD",
    sort_order: 40,
  },
  {
    method_key: "cash_slsh",
    display_name: "Cash SLSH",
    kind: "cash",
    currency: "SLSH",
    account_name: "Cash on Hand - SLSH",
    sort_order: 50,
  },
  {
    method_key: "cash_usd",
    display_name: "Cash USD",
    kind: "cash",
    currency: "USD",
    account_name: "Cash on Hand - USD",
    sort_order: 60,
  },
  {
    method_key: "cheque",
    display_name: "Cheque",
    kind: "cheque",
    currency: "USD",
    account_name: "Cheques Receivable",
    sort_order: 70,
  },
];

function normalizePaymentMethodKey(value) {
  const raw = String(value || "")
    .trim()
    .toLowerCase();
  if (!raw || raw === "cash") return "cash_usd";
  if (raw === "zaad dollar") return "zaad_usd";
  if (raw === "edahab dolar" || raw === "edahab dollar") return "edahab_usd";
  if (raw === "cash dollar" || raw === "cash dolar") return "cash_usd";
  return raw
    .replace(/[$]/g, "usd")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

let paymentMethodsReady = false;

async function ensurePaymentMethodsTable(db = pool) {
  if (paymentMethodsReady) return;
  await db.query(`
    CREATE TABLE IF NOT EXISTS payment_methods (
      id SERIAL PRIMARY KEY,
      method_key TEXT NOT NULL UNIQUE,
      display_name TEXT NOT NULL,
      kind TEXT NOT NULL DEFAULT 'cash',
      currency TEXT NOT NULL DEFAULT 'USD',
      account_name TEXT NOT NULL DEFAULT 'Cash on Hand',
      is_active BOOLEAN NOT NULL DEFAULT true,
      sort_order INTEGER NOT NULL DEFAULT 100,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);
  await db.query(`
    ALTER TABLE payment_methods
      ADD COLUMN IF NOT EXISTS kind TEXT NOT NULL DEFAULT 'cash',
      ADD COLUMN IF NOT EXISTS currency TEXT NOT NULL DEFAULT 'USD',
      ADD COLUMN IF NOT EXISTS account_name TEXT NOT NULL DEFAULT 'Cash on Hand',
      ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT true,
      ADD COLUMN IF NOT EXISTS sort_order INTEGER NOT NULL DEFAULT 100,
      ADD COLUMN IF NOT EXISTS created_at TIMESTAMPTZ DEFAULT NOW(),
      ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW()
  `);
  for (const method of DEFAULT_PAYMENT_METHODS) {
    await db.query(
      `INSERT INTO payment_methods
         (method_key, display_name, kind, currency, account_name, sort_order)
       VALUES ($1,$2,$3,$4,$5,$6)
       ON CONFLICT (method_key) DO UPDATE SET
         display_name = EXCLUDED.display_name,
         kind = EXCLUDED.kind,
         currency = EXCLUDED.currency,
         account_name = EXCLUDED.account_name,
         sort_order = EXCLUDED.sort_order,
         updated_at = NOW()`,
      [
        method.method_key,
        method.display_name,
        method.kind,
        method.currency,
        method.account_name,
        method.sort_order,
      ],
    );
  }
  paymentMethodsReady = true;
}

async function resolvePaymentMethod(db, value, options = {}) {
  const { requireActive = true } = options;
  await ensurePaymentMethodsTable(db);
  const key = normalizePaymentMethodKey(value);
  const { rows } = await db.query(
    `SELECT *
     FROM payment_methods
     WHERE method_key = $1 OR lower(display_name) = lower($2)
     LIMIT 1`,
    [key, String(value || "")],
  );
  if (!rows.length) throw httpError(400, "Select a valid payment method");
  const method = rows[0];
  if (requireActive && method.is_active === false) {
    throw httpError(409, `${method.display_name} is inactive`);
  }
  return method;
}

function cashReceiptDebitAccount(method) {
  return method?.account_name || "Cash on Hand";
}

app.get("/api/payment-methods", requireAuth, async (req, res) => {
  try {
    await ensurePaymentMethodsTable();
    const includeInactive = req.query.include_inactive === "true";
    if (includeInactive && !canManageSystem(req.user)) {
      return res.status(403).json({ error: "Admin access required" });
    }
    const { rows } = await pool.query(
      `SELECT pm.*,
              NOT EXISTS (
                SELECT 1 FROM cash_sales cs
                WHERE COALESCE(cs.payment_method, '') = pm.method_key
              ) AS can_delete
       FROM payment_methods pm
       WHERE ($1::boolean = true OR pm.is_active = true)
       ORDER BY pm.sort_order ASC, pm.display_name ASC`,
      [includeInactive],
    );
    res.json(rows);
  } catch (err) {
    console.error("payment-methods GET:", err);
    res
      .status(500)
      .json({ error: err.message || "Failed to fetch payment methods" });
  }
});

app.post(
  "/api/payment-methods",
  requireAuth,
  requireAdmin,
  async (req, res) => {
    const {
      display_name,
      method_key,
      kind,
      currency,
      account_name,
      is_active,
    } = req.body;
    if (!display_name?.trim()) {
      return res.status(400).json({ error: "Payment method name is required" });
    }
    const normalizedKey = normalizePaymentMethodKey(method_key || display_name);
    if (!normalizedKey) {
      return res.status(400).json({ error: "Payment method key is invalid" });
    }
    try {
      await ensurePaymentMethodsTable();
      const nextOrder = await pool.query(
        "SELECT COALESCE(MAX(sort_order), 0) + 10 AS sort_order FROM payment_methods",
      );
      const { rows } = await pool.query(
        `INSERT INTO payment_methods
         (method_key, display_name, kind, currency, account_name, is_active, sort_order)
       VALUES ($1,$2,$3,$4,$5,$6,$7)
       RETURNING *`,
        [
          normalizedKey,
          display_name.trim(),
          kind || "cash",
          String(currency || "USD").toUpperCase(),
          account_name?.trim() || display_name.trim(),
          is_active !== false,
          Number(nextOrder.rows[0].sort_order || 100),
        ],
      );
      res.status(201).json(rows[0]);
    } catch (err) {
      if (err.code === "23505") {
        return res.status(409).json({ error: "Payment method already exists" });
      }
      console.error("payment-methods POST:", err);
      res
        .status(500)
        .json({ error: err.message || "Failed to create payment method" });
    }
  },
);

app.put(
  "/api/payment-methods/:id",
  requireAuth,
  requireAdmin,
  async (req, res) => {
    const { id } = req.params;
    const { display_name, kind, currency, account_name, is_active } = req.body;
    try {
      await ensurePaymentMethodsTable();
      const sets = [];
      const values = [];
      if (display_name !== undefined) {
        if (!display_name.trim()) {
          return res
            .status(400)
            .json({ error: "Payment method name is required" });
        }
        values.push(display_name.trim());
        sets.push(`display_name = $${values.length}`);
      }
      if (kind !== undefined) {
        values.push(kind || "cash");
        sets.push(`kind = $${values.length}`);
      }
      if (currency !== undefined) {
        values.push(String(currency || "USD").toUpperCase());
        sets.push(`currency = $${values.length}`);
      }
      if (account_name !== undefined) {
        values.push(
          account_name?.trim() || display_name?.trim() || "Cash on Hand",
        );
        sets.push(`account_name = $${values.length}`);
      }
      if (is_active !== undefined) {
        values.push(Boolean(is_active));
        sets.push(`is_active = $${values.length}`);
      }
      if (!sets.length)
        return res.status(400).json({ error: "Nothing to update" });
      sets.push("updated_at = NOW()");
      values.push(id);
      const { rows } = await pool.query(
        `UPDATE payment_methods
       SET ${sets.join(", ")}
       WHERE id = $${values.length}
       RETURNING *`,
        values,
      );
      if (!rows.length)
        return res.status(404).json({ error: "Payment method not found" });
      res.json(rows[0]);
    } catch (err) {
      console.error("payment-methods PUT:", err);
      res
        .status(500)
        .json({ error: err.message || "Failed to update payment method" });
    }
  },
);

app.delete(
  "/api/payment-methods/:id",
  requireAuth,
  requireAdmin,
  async (req, res) => {
    const { id } = req.params;
    try {
      await ensurePaymentMethodsTable();
      const methodRes = await pool.query(
        "SELECT * FROM payment_methods WHERE id = $1",
        [id],
      );
      if (!methodRes.rows.length) {
        return res.status(404).json({ error: "Payment method not found" });
      }
      const method = methodRes.rows[0];
      const used = await pool.query(
        "SELECT COUNT(*)::int AS count FROM cash_sales WHERE payment_method = $1",
        [method.method_key],
      );
      if (Number(used.rows[0].count || 0) > 0) {
        return res.status(409).json({
          error:
            "This payment method has approved transactions. Deactivate it instead of deleting.",
        });
      }
      await pool.query("DELETE FROM payment_methods WHERE id = $1", [id]);
      res.json({ message: "Payment method deleted" });
    } catch (err) {
      console.error("payment-methods DELETE:", err);
      res
        .status(500)
        .json({ error: err.message || "Failed to delete payment method" });
    }
  },
);

// ================================================================
// CASH SALES ROUTES (Department Scoped)
// ================================================================

let cashSalesDepartmentColumnReady = false;

async function ensureCashSalesDepartmentColumn() {
  if (cashSalesDepartmentColumnReady) return;

  await pool.query(`
    ALTER TABLE cash_sales
    ADD COLUMN IF NOT EXISTS department_id INTEGER,
    ADD COLUMN IF NOT EXISTS subtotal DECIMAL(15, 2) DEFAULT 0,
    ADD COLUMN IF NOT EXISTS tax_amount DECIMAL(15, 2) DEFAULT 0,
    ADD COLUMN IF NOT EXISTS total_amount DECIMAL(15, 2) DEFAULT 0,
    ADD COLUMN IF NOT EXISTS payment_method TEXT,
    ADD COLUMN IF NOT EXISTS payment_reference TEXT,
    ADD COLUMN IF NOT EXISTS cashier_name TEXT,
    ADD COLUMN IF NOT EXISTS cashier_approved_by INTEGER,
    ADD COLUMN IF NOT EXISTS cashier_approved_at TIMESTAMPTZ,
    ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'paid',
    ADD COLUMN IF NOT EXISTS draft_origin BOOLEAN NOT NULL DEFAULT false,
    ADD COLUMN IF NOT EXISTS returned_amount DECIMAL(15, 2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS returned_cost_amount DECIMAL(15, 2) NOT NULL DEFAULT 0
  `);

  await pool.query(`
    ALTER TABLE cash_sale_items
    ADD COLUMN IF NOT EXISTS cost_price DECIMAL(15, 2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS returned_quantity DECIMAL(15, 2) NOT NULL DEFAULT 0
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS cash_returns (
      id SERIAL PRIMARY KEY,
      return_no TEXT NOT NULL UNIQUE,
      sale_id INTEGER NOT NULL REFERENCES cash_sales(id),
      return_date DATE NOT NULL DEFAULT CURRENT_DATE,
      total_amount DECIMAL(15, 2) NOT NULL DEFAULT 0,
      revenue_amount DECIMAL(15, 2) NOT NULL DEFAULT 0,
      tax_amount DECIMAL(15, 2) NOT NULL DEFAULT 0,
      cost_amount DECIMAL(15, 2) NOT NULL DEFAULT 0,
      refund_method TEXT DEFAULT 'cash',
      notes TEXT,
      created_by TEXT,
      created_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS cash_return_items (
      id SERIAL PRIMARY KEY,
      return_id INTEGER NOT NULL REFERENCES cash_returns(id) ON DELETE CASCADE,
      sale_item_id INTEGER NOT NULL REFERENCES cash_sale_items(id),
      part_id INTEGER REFERENCES inventory(id),
      quantity DECIMAL(15, 2) NOT NULL,
      unit_price DECIMAL(15, 2) NOT NULL,
      cost_price DECIMAL(15, 2) NOT NULL DEFAULT 0,
      subtotal DECIMAL(15, 2) NOT NULL,
      revenue_amount DECIMAL(15, 2) NOT NULL DEFAULT 0,
      tax_amount DECIMAL(15, 2) NOT NULL DEFAULT 0,
      cost_amount DECIMAL(15, 2) NOT NULL DEFAULT 0
    )
  `);

  await pool.query(`
    UPDATE cash_sales
    SET status = COALESCE(status, 'paid'),
        draft_origin = CASE
          WHEN COALESCE(status, 'paid') IN ('draft', 'unpaid') THEN true
          ELSE COALESCE(draft_origin, false)
        END,
        total_amount = COALESCE(total_amount, final_total, 0),
        returned_amount = COALESCE(returned_amount, 0),
        returned_cost_amount = COALESCE(returned_cost_amount, 0)
    WHERE status IS NULL
       OR COALESCE(status, 'paid') IN ('draft', 'unpaid')
       OR draft_origin IS NULL
       OR total_amount IS NULL
       OR returned_amount IS NULL
       OR returned_cost_amount IS NULL
  `);

  await pool.query(`
    UPDATE cash_sale_items
    SET returned_quantity = COALESCE(returned_quantity, 0),
        cost_price = COALESCE(cost_price, 0)
    WHERE returned_quantity IS NULL
       OR cost_price IS NULL
  `);

  await pool.query(`
    DO $$
    BEGIN
      IF EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'cash_sales_status_check'
          AND conrelid = 'cash_sales'::regclass
      ) THEN
        ALTER TABLE cash_sales DROP CONSTRAINT cash_sales_status_check;
      END IF;

      ALTER TABLE cash_sales
      ADD CONSTRAINT cash_sales_status_check
      CHECK (status IN ('paid', 'draft', 'unpaid', 'returned', 'partially_returned'));
    EXCEPTION
      WHEN duplicate_object THEN NULL;
    END $$;
  `);

  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_cash_sales_department_id
    ON cash_sales (department_id)
  `);

  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_cash_sales_status
    ON cash_sales (status)
  `);

  await pool.query(`
    UPDATE cash_sales cs
    SET department_id = fallback.id
    FROM (
      SELECT d.id
      FROM departments d
      WHERE d.is_active = true
      ORDER BY
        CASE
          WHEN d.type = 'selling' THEN 0
          WHEN d.type = 'store' THEN 1
          WHEN d.type = 'management' THEN 2
          ELSE 3
        END,
        d.name ASC
      LIMIT 1
    ) fallback
    WHERE cs.department_id IS NULL
      AND fallback.id IS NOT NULL
  `);

  cashSalesDepartmentColumnReady = true;
}

const SERIAL_DOCUMENTS = {
  cash_sale: {
    label: "Cash Sale",
    table: "cash_sales",
    column: "serial_no",
    basePrefix: "CSH",
    allowedTypes: SALES_DEPARTMENT_TYPES,
  },
  credit_invoice: {
    label: "Credit Invoice",
    table: "credit_invoices",
    column: "serial_no",
    basePrefix: "CRD",
    allowedTypes: SALES_DEPARTMENT_TYPES,
  },
  credit_receipt: {
    label: "Credit Receipt",
    table: "credit_payments",
    column: "reference",
    basePrefix: "RCP",
    allowedTypes: SALES_DEPARTMENT_TYPES,
  },
  cash_return: {
    label: "Cash Return",
    table: "cash_returns",
    column: "return_no",
    basePrefix: "CSR",
    allowedTypes: SALES_DEPARTMENT_TYPES,
  },
  credit_return: {
    label: "Credit Return",
    table: "credit_returns",
    column: "return_no",
    basePrefix: "CRN",
    allowedTypes: SALES_DEPARTMENT_TYPES,
  },
};

let serialSettingsReady = false;

async function ensureSerialSettingsTable(db = pool) {
  if (serialSettingsReady) return;
  await db.query(`
    CREATE TABLE IF NOT EXISTS department_serial_settings (
      id SERIAL PRIMARY KEY,
      department_id INTEGER NOT NULL REFERENCES departments(id) ON DELETE CASCADE,
      document_type TEXT NOT NULL,
      mode TEXT NOT NULL DEFAULT 'auto',
      prefix TEXT NOT NULL,
      next_number INTEGER NOT NULL DEFAULT 1,
      padding INTEGER NOT NULL DEFAULT 4,
      include_year_month BOOLEAN NOT NULL DEFAULT true,
      updated_at TIMESTAMPTZ DEFAULT NOW(),
      UNIQUE (department_id, document_type)
    )
  `);
  await db.query(`
    ALTER TABLE department_serial_settings
      ADD COLUMN IF NOT EXISTS mode TEXT NOT NULL DEFAULT 'auto',
      ADD COLUMN IF NOT EXISTS prefix TEXT NOT NULL DEFAULT 'DOC',
      ADD COLUMN IF NOT EXISTS next_number INTEGER NOT NULL DEFAULT 1,
      ADD COLUMN IF NOT EXISTS padding INTEGER NOT NULL DEFAULT 4,
      ADD COLUMN IF NOT EXISTS include_year_month BOOLEAN NOT NULL DEFAULT true,
      ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW()
  `);
  await db.query(`
    DO $$
    BEGIN
      IF EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'department_serial_settings_mode_check'
          AND conrelid = 'department_serial_settings'::regclass
      ) THEN
        ALTER TABLE department_serial_settings
        DROP CONSTRAINT department_serial_settings_mode_check;
      END IF;

      ALTER TABLE department_serial_settings
      ADD CONSTRAINT department_serial_settings_mode_check
      CHECK (mode IN ('auto', 'book'));
    EXCEPTION
      WHEN duplicate_object THEN NULL;
    END $$
  `);
  serialSettingsReady = true;
}

function serialDocument(documentType) {
  const doc = SERIAL_DOCUMENTS[documentType];
  if (!doc) throw httpError(400, "Unknown serial document type");
  return doc;
}

function departmentSerialCode(department) {
  const text = String(department?.name || "")
    .toUpperCase()
    .replace(/[^A-Z0-9 ]+/g, " ")
    .trim();
  const words = text.split(/\s+/).filter(Boolean);
  const initials = words
    .map((word) => word[0])
    .join("")
    .slice(0, 4);
  const compact = text.replace(/[^A-Z0-9]+/g, "").slice(0, 4);
  return initials || compact || `D${department?.id || "0"}`;
}

function defaultSerialPrefix(documentType, department) {
  const doc = serialDocument(documentType);
  return `${departmentSerialCode(department)}-${doc.basePrefix}`;
}

function serialPeriod() {
  const now = new Date();
  return `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}`;
}

function formatDepartmentSerial(setting, number) {
  const padded = String(Number(number) || 1).padStart(
    Math.max(1, Number(setting.padding) || 4),
    "0",
  );
  return [
    String(setting.prefix || "DOC")
      .trim()
      .toUpperCase(),
    setting.include_year_month === false ? null : serialPeriod(),
    padded,
  ]
    .filter(Boolean)
    .join("-");
}

function normalizeSubmittedSerial(raw) {
  const serial = String(raw || "")
    .trim()
    .replace(/\s+/g, " ")
    .toUpperCase();
  if (!serial) return "";
  if (serial.length > 60) {
    throw httpError(400, "Serial number cannot exceed 60 characters");
  }
  if (!/^[A-Z0-9][A-Z0-9 ._/-]*$/.test(serial)) {
    throw httpError(
      400,
      "Serial number can only use letters, numbers, spaces, dots, slashes, underscores, and hyphens",
    );
  }
  return serial;
}

async function ensureDepartmentSerialSetting(
  db,
  department,
  documentType,
  lock = false,
) {
  await ensureSerialSettingsTable(db);
  serialDocument(documentType);
  const prefix = defaultSerialPrefix(documentType, department);
  await db.query(
    `INSERT INTO department_serial_settings
       (department_id, document_type, mode, prefix, next_number, padding, include_year_month)
     VALUES ($1, $2, 'auto', $3, 1, 4, true)
     ON CONFLICT (department_id, document_type) DO NOTHING`,
    [department.id, documentType, prefix],
  );
  const { rows } = await db.query(
    `SELECT *
     FROM department_serial_settings
     WHERE department_id = $1 AND document_type = $2
     ${lock ? "FOR UPDATE" : ""}`,
    [department.id, documentType],
  );
  return rows[0];
}

async function serialExists(db, documentType, serial) {
  const doc = serialDocument(documentType);
  const { rows } = await db.query(
    `SELECT 1 FROM ${doc.table} WHERE LOWER(${doc.column}) = LOWER($1) LIMIT 1`,
    [serial],
  );
  return rows.length > 0;
}

async function resolveSerialDepartment(
  db,
  req,
  requestedDepartmentId,
  documentType,
) {
  const doc = serialDocument(documentType);
  const allowedTypes = doc.allowedTypes || [];
  let department =
    req.isManagement && requestedDepartmentId
      ? await getDepartmentContext(db, requestedDepartmentId)
      : await requireUserDepartment(db, req, {
          requireLocation: allowedTypes.includes("selling"),
          allowedTypes,
        });

  if (!department || department.is_active === false) {
    throw httpError(400, "Serial department is inactive or missing");
  }
  if (allowedTypes.length && !allowedTypes.includes(department.type)) {
    throw httpError(
      400,
      `${doc.label} serials must belong to a ${allowedTypes.join("/")} department`,
    );
  }
  return department;
}

async function previewDepartmentSerial(
  db,
  req,
  documentType,
  requestedDepartmentId,
) {
  const department = await resolveSerialDepartment(
    db,
    req,
    requestedDepartmentId,
    documentType,
  );
  const setting = await ensureDepartmentSerialSetting(
    db,
    department,
    documentType,
    false,
  );
  return {
    document_type: documentType,
    department_id: department.id,
    department_name: department.name,
    mode: setting.mode,
    editable: setting.mode === "book",
    serial:
      setting.mode === "book"
        ? ""
        : formatDepartmentSerial(setting, setting.next_number),
    prefix: setting.prefix,
    next_number: setting.next_number,
    padding: setting.padding,
    include_year_month: setting.include_year_month,
  };
}

async function assignDepartmentSerial(
  db,
  { req, documentType, department, submittedSerial },
) {
  const setting = await ensureDepartmentSerialSetting(
    db,
    department,
    documentType,
    true,
  );

  if (setting.mode === "book") {
    const serial = normalizeSubmittedSerial(submittedSerial);
    if (!serial) {
      throw httpError(
        400,
        `${serialDocument(documentType).label} requires a book invoice number`,
      );
    }
    if (await serialExists(db, documentType, serial)) {
      throw httpError(409, `Serial number ${serial} is already used`);
    }
    return serial;
  }

  let nextNumber = Number(setting.next_number) || 1;
  let serial = formatDepartmentSerial(setting, nextNumber);
  for (let attempt = 0; attempt < 1000; attempt += 1) {
    if (!(await serialExists(db, documentType, serial))) break;
    nextNumber += 1;
    serial = formatDepartmentSerial(setting, nextNumber);
  }
  if (await serialExists(db, documentType, serial)) {
    throw httpError(409, "Unable to allocate a unique serial number");
  }

  await db.query(
    `UPDATE department_serial_settings
     SET next_number = $1, updated_at = NOW()
     WHERE id = $2`,
    [nextNumber + 1, setting.id],
  );

  return serial;
}

app.get("/api/serial-settings", requireAuth, requireAdmin, async (req, res) => {
  try {
    await ensureSerialSettingsTable();
    const departments = (
      await pool.query(
        "SELECT id, name, type, is_active FROM departments ORDER BY name ASC",
      )
    ).rows;

    for (const department of departments) {
      for (const documentType of Object.keys(SERIAL_DOCUMENTS)) {
        await ensureDepartmentSerialSetting(
          pool,
          department,
          documentType,
          false,
        );
      }
    }

    const settings = (
      await pool.query(
        `SELECT s.*, d.name AS department_name, d.type AS department_type
       FROM department_serial_settings s
       JOIN departments d ON d.id = s.department_id
       ORDER BY d.name ASC,
         CASE s.document_type
           WHEN 'cash_sale' THEN 1
           WHEN 'credit_invoice' THEN 2
           WHEN 'credit_receipt' THEN 3
           WHEN 'cash_return' THEN 4
           WHEN 'credit_return' THEN 5
           ELSE 9
         END`,
      )
    ).rows;

    res.json({
      documents: Object.entries(SERIAL_DOCUMENTS).map(([value, doc]) => ({
        value,
        label: doc.label,
        base_prefix: doc.basePrefix,
      })),
      departments,
      settings,
    });
  } catch (err) {
    console.error("serial-settings GET:", err);
    res
      .status(500)
      .json({ error: err.message || "Failed to load serial settings" });
  }
});

app.put("/api/serial-settings", requireAuth, requireAdmin, async (req, res) => {
  const {
    department_id,
    document_type,
    mode,
    prefix,
    next_number,
    padding,
    include_year_month,
  } = req.body || {};
  try {
    const doc = serialDocument(document_type);
    const department = await getDepartmentContext(pool, department_id);
    if (!department) throw httpError(404, "Department not found");

    const cleanMode = mode === "book" ? "book" : "auto";
    const cleanPrefix = String(
      prefix || defaultSerialPrefix(document_type, department),
    )
      .trim()
      .toUpperCase()
      .replace(/\s+/g, "-");
    if (!/^[A-Z0-9][A-Z0-9_-]*$/.test(cleanPrefix)) {
      throw httpError(
        400,
        "Prefix can only use letters, numbers, underscores, and hyphens",
      );
    }
    const cleanNext = Math.max(1, Number.parseInt(next_number, 10) || 1);
    const cleanPadding = Math.min(
      10,
      Math.max(1, Number.parseInt(padding, 10) || 4),
    );

    await ensureSerialSettingsTable();
    const { rows } = await pool.query(
      `INSERT INTO department_serial_settings
         (department_id, document_type, mode, prefix, next_number, padding, include_year_month, updated_at)
       VALUES ($1,$2,$3,$4,$5,$6,$7,NOW())
       ON CONFLICT (department_id, document_type)
       DO UPDATE SET
         mode = EXCLUDED.mode,
         prefix = EXCLUDED.prefix,
         next_number = EXCLUDED.next_number,
         padding = EXCLUDED.padding,
         include_year_month = EXCLUDED.include_year_month,
         updated_at = NOW()
       RETURNING *`,
      [
        department.id,
        document_type,
        cleanMode,
        cleanPrefix,
        cleanNext,
        cleanPadding,
        include_year_month !== false,
      ],
    );

    await logActivity({
      userId: req.user.id,
      username: req.user.username,
      fullName: req.user.full_name,
      departmentId: department.id,
      action: "UPDATE_SERIAL_SETTINGS",
      module: "settings",
      reference: `${department.name}-${doc.label}`,
      description: `Updated ${doc.label} serials to ${cleanMode} mode`,
      ip: req.ip,
    });

    res.json(rows[0]);
  } catch (err) {
    const status = err.status || 500;
    res
      .status(status)
      .json({ error: err.message || "Failed to save serial settings" });
  }
});

app.get("/api/next-serial", requireAuth, async (req, res) => {
  try {
    const serial = await previewDepartmentSerial(
      pool,
      req,
      "cash_sale",
      req.query.department_id,
    );
    res.json(serial);
  } catch (err) {
    const status = err.status || 500;
    res
      .status(status)
      .json({ error: err.message || "Could not generate serial" });
  }
});

app.post("/api/cash-sales", requireAuth, async (req, res) => {
  const {
    customer_name,
    items = [],
    discount_amount,
    delivery_fee,
    tax_rate,
    payment_method,
    status,
    is_draft,
    serial_no,
    department_id: requested_department_id,
  } = req.body;
  const client = await pool.connect();

  try {
    await ensureCashSalesDepartmentColumn();
    await ensurePaymentMethodsTable(client);
    await ensureInventoryAuditTables();
    await ensureInventoryPricingSchema(pool);
    if (!is_draft && status !== "draft" && status !== "unpaid") {
      await ensureJournalPostingSchema();
    }
    await client.query("BEGIN");
    requireSalesPostingRole(req);

    let department =
      req.isManagement && requested_department_id
        ? await getDepartmentContext(client, requested_department_id)
        : await requireUserDepartment(client, req, {
            requireLocation: true,
            allowedTypes: SALES_DEPARTMENT_TYPES,
          });
    if (!department || department.is_active === false) {
      throw httpError(400, "Selected department is inactive or missing");
    }
    if (!SALES_DEPARTMENT_TYPES.includes(department.type)) {
      throw httpError(
        400,
        "Cash sales must be assigned to a selling or store department",
      );
    }
    if (!department.location_ids?.length) {
      throw httpError(
        409,
        "Selected department must be linked to a stock location",
      );
    }
    const department_id = department.id;
    const realSerial = await assignDepartmentSerial(client, {
      req,
      documentType: "cash_sale",
      department,
      submittedSerial: serial_no,
    });
    const locationId = Number(department.location_id);
    const saleStatus =
      is_draft || status === "draft"
        ? "draft"
        : status === "unpaid"
          ? "unpaid"
          : "paid";
    if (saleStatus === "paid") requireCashierApprovalRole(req);
    const receiptMethod =
      saleStatus === "paid"
        ? await resolvePaymentMethod(client, payment_method || "cash_usd")
        : null;
    const prepared =
      saleStatus === "paid"
        ? await prepareSaleItems(client, items, {
            locationId,
            reference: realSerial,
            performedBy: req.user?.username || "system",
            departmentType: department.type,
          })
        : await prepareDraftSaleItems(client, items, {
            locationId,
            departmentType: department.type,
          });
    const totals = calculateSaleTotals({
      subtotal: prepared.subtotal,
      discount: discount_amount,
      delivery: delivery_fee,
      taxRate: tax_rate,
    });

    const saleResult = await client.query(
      `INSERT INTO cash_sales
         (serial_no, customer_name, cashier_name, subtotal, total_amount, final_total,
          discount_amount, delivery_fee, tax_amount, payment_method, payment_reference,
          cashier_approved_by, cashier_approved_at, status, draft_origin, sale_date, department_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,NOW(),$16)
       RETURNING id`,
      [
        realSerial,
        customer_name || "Cash Customer",
        req.user?.full_name || req.user?.username || null,
        totals.subtotal,
        totals.total,
        totals.total,
        totals.discount,
        totals.delivery,
        totals.taxAmount,
        receiptMethod?.method_key || null,
        null,
        saleStatus === "paid" ? req.user?.id || null : null,
        saleStatus === "paid" ? new Date() : null,
        saleStatus,
        saleStatus !== "paid",
        department_id,
      ],
    );
    const saleId = saleResult.rows[0].id;

    for (const item of prepared.lines) {
      await client.query(
        `INSERT INTO cash_sale_items (sale_id, part_id, quantity, unit_price, cost_price, subtotal)
         VALUES ($1,$2,$3,$4,$5,$6)`,
        [
          saleId,
          item.part_id,
          item.quantity,
          item.unit_price,
          item.cost_price,
          item.subtotal,
        ],
      );
    }

    const revenueAmount = totals.subtotal - totals.discount + totals.delivery;
    if (saleStatus === "paid") {
      await postJournalEntries(
        [
          {
            date: todaySql(),
            reference: realSerial,
            description: `Cash sale ${realSerial}`,
            debit: cashReceiptDebitAccount(receiptMethod),
            credit: "Sales Revenue",
            amount: revenueAmount,
            type: "sale",
            module: "cash",
            departmentId: department_id,
          },
          totals.taxAmount > 0 && {
            date: todaySql(),
            reference: realSerial,
            description: `Tax on cash sale ${realSerial}`,
            debit: cashReceiptDebitAccount(receiptMethod),
            credit: "Tax Payable",
            amount: totals.taxAmount,
            type: "tax",
            module: "cash",
            departmentId: department_id,
          },
          prepared.totalCost > 0 && {
            date: todaySql(),
            reference: realSerial,
            description: `Cost of goods sold for ${realSerial}`,
            debit: "Cost of Goods Sold",
            credit: "Inventory",
            amount: prepared.totalCost,
            type: "cogs",
            module: "cash",
            departmentId: department_id,
          },
        ].filter(Boolean),
        client,
      );
    }

    await client.query("COMMIT");

    await logActivity({
      userId: req.user.id,
      username: req.user.username,
      fullName: req.user.full_name,
      departmentId: department_id,
      action:
        saleStatus === "draft"
          ? "CASH_SALE_DRAFT"
          : saleStatus === "unpaid"
            ? "CASH_SALE_PENDING"
            : "CASH_SALE",
      module: "sales",
      reference: realSerial,
      description:
        saleStatus === "draft"
          ? `Draft cash sale ${realSerial}`
          : saleStatus === "unpaid"
            ? `Cash sale pending cashier approval ${realSerial}`
            : `Cash sale ${realSerial}`,
      amount: totals.total,
      ip: req.ip,
    });

    res.status(200).json({
      message:
        saleStatus === "draft"
          ? "Draft sale saved"
          : saleStatus === "unpaid"
            ? "Sale sent to cashier for payment approval"
            : "Sale successful",
      id: saleId,
      serial: realSerial,
      status: saleStatus,
      totals,
      journal_entries:
        saleStatus === "paid" ? (totals.taxAmount > 0 ? 3 : 2) : 0,
    });
  } catch (err) {
    await client.query("ROLLBACK");
    const status = err.status || 500;
    res.status(status).json({ error: err.message });
  } finally {
    client.release();
  }
});

app.get("/api/cash-sales", requireAuth, async (req, res) => {
  const { from, to, department_id, status } = req.query;
  try {
    await ensureCashSalesDepartmentColumn();
    await ensurePaymentMethodsTable();

    let queryText = `
      SELECT cs.id, cs.serial_no, cs.customer_name, cs.cashier_name,
        COALESCE(cs.subtotal, 0) AS subtotal,
        COALESCE(cs.total_amount, cs.final_total, 0) AS total_amount,
        cs.final_total, cs.discount_amount, cs.delivery_fee, cs.tax_amount,
        COALESCE(cs.returned_amount, 0) AS returned_amount,
        COALESCE(cs.returned_cost_amount, 0) AS returned_cost_amount,
        COALESCE(cs.draft_origin, false) AS draft_origin,
        GREATEST(0, COALESCE(cs.final_total, 0) - COALESCE(cs.returned_amount, 0)) AS net_total,
        COALESCE(cs.status, 'paid') AS status,
        cs.payment_method, pm.display_name AS payment_method_name,
        pm.kind AS payment_method_kind, pm.currency AS payment_currency,
        pm.account_name AS payment_account_name,
        cs.payment_reference, cs.cashier_approved_at, cs.cashier_approved_by,
        approver.full_name AS cashier_approved_by_name,
        cs.sale_date, cs.department_id,
        d.name AS department_name, d.type AS department_type,
        COALESCE(
          json_agg(
            json_build_object(
              'id', csi.id,
              'part_id', csi.part_id,
              'part_name', inv.part_name,
              'quantity', csi.quantity,
              'returned_quantity', COALESCE(csi.returned_quantity, 0),
              'returnable_quantity', GREATEST(0, csi.quantity - COALESCE(csi.returned_quantity, 0)),
              'unit_price', csi.unit_price,
              'cost_price', COALESCE(csi.cost_price, inv.cost_price, 0),
              'subtotal', csi.quantity * csi.unit_price
            )
            ORDER BY csi.id
          ) FILTER (WHERE csi.id IS NOT NULL),
          '[]'
        ) AS items
      FROM cash_sales cs
      LEFT JOIN cash_sale_items csi ON csi.sale_id = cs.id
      LEFT JOIN inventory inv ON inv.id = csi.part_id
      LEFT JOIN payment_methods pm ON pm.method_key = cs.payment_method
      LEFT JOIN users approver ON approver.id = cs.cashier_approved_by
      LEFT JOIN departments d ON d.id = cs.department_id
    `;
    const values = [],
      conditions = [];

    // Department scoping
    if (!req.isManagement) {
      if (!req.user.department_id) return res.json([]);
      values.push(req.user.department_id);
      conditions.push(`cs.department_id = $${values.length}`);
    } else if (department_id && department_id !== "all") {
      values.push(department_id);
      conditions.push(`cs.department_id = $${values.length}`);
    }

    if (from) {
      values.push(from);
      conditions.push(`cs.sale_date::date >= $${values.length}`);
    }
    if (to) {
      values.push(to);
      conditions.push(`cs.sale_date::date <= $${values.length}`);
    }
    if (status === "paid") {
      conditions.push(
        `COALESCE(cs.status, 'paid') IN ('paid', 'partially_returned')`,
      );
    } else if (status === "draft") {
      conditions.push(
        `COALESCE(cs.draft_origin, false) = true AND COALESCE(cs.status, 'paid') IN ('draft', 'unpaid')`,
      );
    } else if (status && status !== "all") {
      values.push(status);
      conditions.push(`COALESCE(cs.status, 'paid') = $${values.length}`);
    }

    if (conditions.length) queryText += ` WHERE ${conditions.join(" AND ")}`;
    queryText += `
      GROUP BY cs.id, cs.serial_no, cs.customer_name, cs.final_total,
        cs.discount_amount, cs.delivery_fee, cs.tax_amount, cs.subtotal,
        cs.total_amount, cs.returned_amount, cs.returned_cost_amount,
        cs.draft_origin, cs.status, cs.payment_method, pm.display_name,
        pm.kind, pm.currency, pm.account_name, cs.payment_reference,
        cs.cashier_approved_at, cs.cashier_approved_by, approver.full_name,
        cs.cashier_name, cs.sale_date,
        cs.department_id, d.name, d.type
      ORDER BY cs.sale_date DESC
    `;

    res.json((await pool.query(queryText, values)).rows);
  } catch (err) {
    console.error("cash-sales GET:", err.message);
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/cash-sales/:id/pay", requireAuth, async (req, res) => {
  const { id } = req.params;
  const { payment_method, payment_reference } = req.body;
  const client = await pool.connect();

  try {
    await ensureCashSalesDepartmentColumn();
    await ensurePaymentMethodsTable(client);
    await ensureInventoryAuditTables();
    await ensureInventoryPricingSchema(pool);
    await ensureJournalPostingSchema();
    await client.query("BEGIN");
    requireCashierApprovalRole(req);
    const receiptMethod = await resolvePaymentMethod(client, payment_method);

    const saleRes = await client.query(
      `SELECT *
       FROM cash_sales
       WHERE id = $1
       FOR UPDATE`,
      [id],
    );
    if (!saleRes.rows.length) throw httpError(404, "Cash sale not found");
    const sale = saleRes.rows[0];
    if (!req.isManagement) {
      if (
        !req.user.department_id ||
        Number(sale.department_id) !== Number(req.user.department_id)
      ) {
        throw httpError(403, "Cash sale belongs to another department");
      }
    }
    const currentStatus = sale.status || "paid";
    if (!["draft", "unpaid"].includes(currentStatus)) {
      throw httpError(
        409,
        "Only draft or unpaid cash sales can be marked paid",
      );
    }

    const itemsRes = await client.query(
      `SELECT csi.*, inv.part_name, inv.quantity AS stock_quantity,
              inv.cost_price, inv.selling_price
       FROM cash_sale_items csi
       JOIN inventory inv ON inv.id = csi.part_id
       WHERE csi.sale_id = $1
       ORDER BY csi.id
       FOR UPDATE`,
      [id],
    );
    if (!itemsRes.rows.length) throw httpError(409, "Cash sale has no items");

    const locationId = await getDepartmentLocationId(
      client,
      sale.department_id || req.user.department_id,
    );
    let totalCost = 0;

    for (const item of itemsRes.rows) {
      const quantity = positiveQuantity(item.quantity);
      const available = Number(item.stock_quantity || 0);
      if (available < quantity) {
        throw httpError(
          409,
          `Insufficient stock for ${item.part_name}. Available: ${available}`,
        );
      }
      const unitPrice = money(item.unit_price);
      const costPrice = money(item.cost_price);
      if (unitPrice < costPrice) {
        throw httpError(
          400,
          `Selling price for ${item.part_name} cannot be below cost`,
        );
      }

      let locationHasStockRow = false;
      if (locationId) {
        const stockRes = await client.query(
          `SELECT quantity
           FROM stock_levels
           WHERE part_id = $1 AND location_id = $2
           FOR UPDATE`,
          [item.part_id, locationId],
        );
        if (stockRes.rows.length) {
          locationHasStockRow = true;
          const locationQty = Number(stockRes.rows[0].quantity || 0);
          if (locationQty < quantity) {
            throw httpError(
              409,
              `Insufficient location stock for ${item.part_name}. Available: ${locationQty}`,
            );
          }
        }
      }

      await client.query(
        "UPDATE inventory SET quantity = quantity - $1 WHERE id = $2",
        [quantity, item.part_id],
      );
      if (locationId && locationHasStockRow) {
        await client.query(
          `UPDATE stock_levels
           SET quantity = quantity - $1,
               updated_at = NOW()
           WHERE part_id = $2 AND location_id = $3`,
          [quantity, item.part_id, locationId],
        );
      }
      await client.query(
        `INSERT INTO stock_movements
           (part_id, location_id, change_qty, reason, reference, performed_by)
         VALUES ($1, $2, $3, 'Sale', $4, $5)`,
        [
          item.part_id,
          locationId,
          -quantity,
          sale.serial_no,
          req.user?.username || "system",
        ],
      );
      await client.query(
        "UPDATE cash_sale_items SET cost_price = $1 WHERE id = $2",
        [costPrice, item.id],
      );
      totalCost = money(totalCost + quantity * costPrice);
    }

    const paidDate = todaySql();
    const revenueAmount = money(
      Number(sale.subtotal || 0) -
        Number(sale.discount_amount || 0) +
        Number(sale.delivery_fee || 0),
    );
    const taxAmount = money(sale.tax_amount || 0);

    await client.query(
      `UPDATE cash_sales
       SET status = 'paid',
           payment_method = $1,
           payment_reference = $2,
           cashier_name = $3,
           cashier_approved_by = $4,
           cashier_approved_at = NOW()
       WHERE id = $5`,
      [
        receiptMethod.method_key,
        payment_reference?.trim() || null,
        req.user?.full_name || req.user?.username,
        req.user?.id || null,
        id,
      ],
    );

    await postJournalEntries(
      [
        {
          date: paidDate,
          reference: sale.serial_no,
          description: `Cash sale ${sale.serial_no}`,
          debit: cashReceiptDebitAccount(receiptMethod),
          credit: "Sales Revenue",
          amount: revenueAmount,
          type: "sale",
          module: "cash",
          departmentId: sale.department_id,
        },
        taxAmount > 0 && {
          date: paidDate,
          reference: sale.serial_no,
          description: `Tax on cash sale ${sale.serial_no}`,
          debit: cashReceiptDebitAccount(receiptMethod),
          credit: "Tax Payable",
          amount: taxAmount,
          type: "tax",
          module: "cash",
          departmentId: sale.department_id,
        },
        totalCost > 0 && {
          date: paidDate,
          reference: sale.serial_no,
          description: `Cost of goods sold for ${sale.serial_no}`,
          debit: "Cost of Goods Sold",
          credit: "Inventory",
          amount: totalCost,
          type: "cogs",
          module: "cash",
          departmentId: sale.department_id,
        },
      ].filter(Boolean),
      client,
    );

    await client.query("COMMIT");
    await logActivity({
      userId: req.user.id,
      username: req.user.username,
      fullName: req.user.full_name,
      departmentId: sale.department_id || req.user.department_id,
      action: "CASH_PAYMENT_APPROVED",
      module: "sales",
      reference: sale.serial_no,
      description: `Cash sale payment approved ${sale.serial_no} via ${receiptMethod.display_name}`,
      amount: sale.final_total,
      ip: req.ip,
    });

    res.json({
      message: "Cash sale payment approved",
      id: Number(id),
      serial: sale.serial_no,
      status: "paid",
      payment_method: receiptMethod.method_key,
      payment_method_name: receiptMethod.display_name,
      total_cost: totalCost,
    });
  } catch (err) {
    await client.query("ROLLBACK");
    const status = err.status || 500;
    res.status(status).json({ error: err.message });
  } finally {
    client.release();
  }
});

app.post("/api/cash-sales/:id/unpaid", requireAuth, async (req, res) => {
  const { id } = req.params;
  try {
    await ensureCashSalesDepartmentColumn();
    const saleRes = await pool.query(
      `SELECT *
       FROM cash_sales
       WHERE id = $1`,
      [id],
    );
    if (!saleRes.rows.length) throw httpError(404, "Cash sale not found");
    const sale = saleRes.rows[0];
    if (!req.isManagement) {
      if (
        !req.user.department_id ||
        Number(sale.department_id) !== Number(req.user.department_id)
      ) {
        throw httpError(403, "Cash sale belongs to another department");
      }
    }
    if ((sale.status || "paid") !== "draft") {
      throw httpError(409, "Only draft cash sales can be marked unpaid");
    }
    await pool.query(
      "UPDATE cash_sales SET status = 'unpaid', draft_origin = true WHERE id = $1",
      [id],
    );
    res.json({ message: "Draft cash sale marked unpaid", status: "unpaid" });
  } catch (err) {
    const status = err.status || 500;
    res.status(status).json({ error: err.message });
  }
});

app.post("/api/cash-sales/:id/return", requireAuth, async (req, res) => {
  const { id } = req.params;
  const {
    items = [],
    full_return = false,
    return_date,
    notes,
    refund_method,
  } = req.body;
  const client = await pool.connect();

  try {
    await requireSalesReturnPermission(client, req);
    await ensureCashSalesDepartmentColumn();
    await ensureInventoryAuditTables();
    await ensureInventoryPricingSchema(pool);
    await ensureJournalPostingSchema();
    await client.query("BEGIN");

    const saleRes = await client.query(
      `SELECT *
       FROM cash_sales
       WHERE id = $1
       FOR UPDATE`,
      [id],
    );
    if (!saleRes.rows.length) throw httpError(404, "Cash sale not found");
    const sale = saleRes.rows[0];
    if (!req.isManagement) {
      if (
        !req.user.department_id ||
        Number(sale.department_id) !== Number(req.user.department_id)
      ) {
        throw httpError(403, "Cash sale belongs to another department");
      }
    }
    if ((sale.status || "paid") === "returned") {
      throw httpError(409, "Cash sale is already returned");
    }

    const saleItemsRes = await client.query(
      `SELECT csi.id, csi.sale_id, csi.part_id, csi.quantity, csi.unit_price,
              COALESCE(csi.cost_price, inv.cost_price, 0) AS cost_price,
              csi.subtotal,
              COALESCE(csi.returned_quantity, 0) AS returned_quantity,
              inv.part_name
       FROM cash_sale_items csi
       LEFT JOIN inventory inv ON inv.id = csi.part_id
       WHERE csi.sale_id = $1
       ORDER BY csi.id
       FOR UPDATE OF csi`,
      [id],
    );
    const saleItems = saleItemsRes.rows;
    if (!saleItems.length)
      throw httpError(409, "Cash sale has no returnable items");

    const requested = new Map();
    if (full_return) {
      for (const line of saleItems) {
        const returnable = money(
          Number(line.quantity) - Number(line.returned_quantity || 0),
        );
        if (returnable > 0) requested.set(Number(line.id), returnable);
      }
    } else if (Array.isArray(items)) {
      for (const raw of items) {
        const itemId = Number(raw.sale_item_id || raw.id);
        if (!Number.isInteger(itemId) || itemId <= 0) {
          throw httpError(
            400,
            "Each return line must reference a cash sale item",
          );
        }
        const qty = positiveQuantity(raw.quantity);
        requested.set(itemId, money((requested.get(itemId) || 0) + qty));
      }
    }
    if (requested.size === 0) {
      throw httpError(400, "Select at least one item quantity to return");
    }

    const subtotalBase = money(sale.subtotal || 0);
    const discountTotal = money(sale.discount_amount || 0);
    const deliveryTotal = money(sale.delivery_fee || 0);
    const taxTotal = money(sale.tax_amount || 0);
    const returnLines = [];
    let returnRevenue = 0;
    let returnTax = 0;
    let returnTotal = 0;
    let returnCost = 0;

    for (const [itemId, qty] of requested.entries()) {
      const line = saleItems.find((x) => Number(x.id) === Number(itemId));
      if (!line) throw httpError(404, `Cash sale item ${itemId} not found`);
      const soldQty = Number(line.quantity || 0);
      const alreadyReturned = Number(line.returned_quantity || 0);
      const returnable = money(soldQty - alreadyReturned);
      if (returnable <= 0) {
        throw httpError(
          409,
          `${line.part_name || "Item"} has already been fully returned`,
        );
      }
      if (qty > returnable) {
        throw httpError(
          400,
          `Return quantity for ${line.part_name || "item"} exceeds remaining quantity (${returnable})`,
        );
      }

      const lineSubtotal = money(qty * Number(line.unit_price || 0));
      const allocationRatio =
        subtotalBase > 0 ? lineSubtotal / subtotalBase : 0;
      const lineDiscount = money(discountTotal * allocationRatio);
      const lineDelivery = money(deliveryTotal * allocationRatio);
      const lineRevenue = money(lineSubtotal - lineDiscount + lineDelivery);
      const lineTax = money(taxTotal * allocationRatio);
      const lineTotal = money(lineRevenue + lineTax);
      const lineCost = money(qty * Number(line.cost_price || 0));

      returnRevenue = money(returnRevenue + lineRevenue);
      returnTax = money(returnTax + lineTax);
      returnTotal = money(returnTotal + lineTotal);
      returnCost = money(returnCost + lineCost);
      returnLines.push({
        sale_item_id: itemId,
        part_id: line.part_id,
        part_name: line.part_name,
        quantity: qty,
        unit_price: money(line.unit_price || 0),
        cost_price: money(line.cost_price || 0),
        subtotal: lineSubtotal,
        revenue_amount: lineRevenue,
        tax_amount: lineTax,
        cost_amount: lineCost,
      });
    }

    if (returnTotal <= 0)
      throw httpError(400, "Return amount must be positive");
    const returnedDate = return_date || todaySql();
    if (Number.isNaN(Date.parse(returnedDate))) {
      throw httpError(400, "Return date is invalid");
    }
    const returnDepartment = await getDepartmentContext(
      client,
      sale.department_id || req.user.department_id,
    );
    if (!returnDepartment) throw httpError(400, "Return department is missing");
    const returnNo = await assignDepartmentSerial(client, {
      req,
      documentType: "cash_return",
      department: returnDepartment,
      submittedSerial: null,
    });
    const returnRes = await client.query(
      `INSERT INTO cash_returns
         (return_no, sale_id, return_date, total_amount, revenue_amount,
          tax_amount, cost_amount, refund_method, notes, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
       RETURNING id`,
      [
        returnNo,
        id,
        returnedDate,
        returnTotal,
        returnRevenue,
        returnTax,
        returnCost,
        refund_method || "cash",
        notes || null,
        req.user?.username || "system",
      ],
    );
    const returnId = returnRes.rows[0].id;
    const postedSale = ["paid", "partially_returned"].includes(
      sale.status || "paid",
    );
    const locationId = await getDepartmentLocationId(
      client,
      sale.department_id || req.user.department_id,
    );

    for (const line of returnLines) {
      await client.query(
        `INSERT INTO cash_return_items
           (return_id, sale_item_id, part_id, quantity, unit_price, cost_price,
            subtotal, revenue_amount, tax_amount, cost_amount)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [
          returnId,
          line.sale_item_id,
          line.part_id,
          line.quantity,
          line.unit_price,
          line.cost_price,
          line.subtotal,
          line.revenue_amount,
          line.tax_amount,
          line.cost_amount,
        ],
      );
      await client.query(
        `UPDATE cash_sale_items
         SET returned_quantity = returned_quantity + $1
         WHERE id = $2`,
        [line.quantity, line.sale_item_id],
      );
      if (postedSale && line.part_id) {
        await client.query(
          "UPDATE inventory SET quantity = quantity + $1 WHERE id = $2",
          [line.quantity, line.part_id],
        );
        if (locationId) {
          await client.query(
            `INSERT INTO stock_levels (part_id, location_id, quantity)
             VALUES ($1, $2, $3)
             ON CONFLICT (part_id, location_id)
             DO UPDATE SET
               quantity = stock_levels.quantity + $3,
               updated_at = NOW()`,
            [line.part_id, locationId, line.quantity],
          );
        }
        await client.query(
          `INSERT INTO stock_movements
             (part_id, location_id, change_qty, reason, reference, performed_by)
           VALUES ($1, $2, $3, 'Cash Return', $4, $5)`,
          [
            line.part_id,
            locationId,
            line.quantity,
            returnNo,
            req.user?.username || "system",
          ],
        );
      }
    }

    const requestQtyByItem = new Map(
      returnLines.map((line) => [
        Number(line.sale_item_id),
        Number(line.quantity),
      ]),
    );
    const allReturned = saleItems.every((line) => {
      const afterReturn =
        Number(line.returned_quantity || 0) +
        Number(requestQtyByItem.get(Number(line.id)) || 0);
      return afterReturn + 0.000001 >= Number(line.quantity || 0);
    });
    const currentStatus = sale.status || "paid";
    const newStatus = allReturned
      ? "returned"
      : postedSale
        ? "partially_returned"
        : currentStatus === "draft"
          ? "draft"
          : "unpaid";

    await client.query(
      `UPDATE cash_sales
       SET returned_amount = COALESCE(returned_amount, 0) + $1,
           returned_cost_amount = COALESCE(returned_cost_amount, 0) + $2,
           status = $3
       WHERE id = $4`,
      [returnTotal, postedSale ? returnCost : 0, newStatus, id],
    );

    if (postedSale) {
      await postJournalEntries(
        [
          {
            date: returnedDate,
            reference: returnNo,
            description: `Cash return for sale ${sale.serial_no}`,
            debit: "Sales Returns and Allowances",
            credit:
              refund_method === "liability"
                ? "Customer Refund Liability"
                : "Cash on Hand",
            amount: returnRevenue,
            type: "sales_return",
            module: "cash",
            departmentId: sale.department_id,
          },
          returnTax > 0 && {
            date: returnedDate,
            reference: returnNo,
            description: `Tax reversal for cash sale ${sale.serial_no}`,
            debit: "Tax Payable",
            credit:
              refund_method === "liability"
                ? "Customer Refund Liability"
                : "Cash on Hand",
            amount: returnTax,
            type: "tax_return",
            module: "cash",
            departmentId: sale.department_id,
          },
          returnCost > 0 && {
            date: returnedDate,
            reference: returnNo,
            description: `Inventory returned from cash sale ${sale.serial_no}`,
            debit: "Inventory",
            credit: "Cost of Goods Sold",
            amount: returnCost,
            type: "cogs_return",
            module: "cash",
            departmentId: sale.department_id,
          },
        ].filter(Boolean),
        client,
      );
    }

    await client.query("COMMIT");
    await logActivity({
      userId: req.user.id,
      username: req.user.username,
      fullName: req.user.full_name,
      departmentId: sale.department_id || req.user.department_id,
      action: "CASH_RETURN",
      module: "sales",
      reference: returnNo,
      description: `Cash return for ${sale.serial_no}`,
      amount: returnTotal,
      ip: req.ip,
    });

    res.status(201).json({
      message: postedSale ? "Cash return posted" : "Draft cash sale returned",
      return_no: returnNo,
      sale_id: Number(id),
      total_amount: returnTotal,
      revenue_amount: returnRevenue,
      tax_amount: returnTax,
      cost_amount: postedSale ? returnCost : 0,
      status: newStatus,
      journal_entries: postedSale ? (returnTax > 0 ? 3 : 2) : 0,
    });
  } catch (err) {
    await client.query("ROLLBACK");
    const status = err.status || 500;
    res.status(status).json({ error: err.message });
  } finally {
    client.release();
  }
});

// ================================================================
// CREDIT SALES ROUTES (Department Scoped)
// ================================================================

app.get("/api/next-serial-credit", requireAuth, async (req, res) => {
  try {
    const documentType =
      req.query.type === "rcp" ? "credit_receipt" : "credit_invoice";
    const serial = await previewDepartmentSerial(
      pool,
      req,
      documentType,
      req.query.department_id,
    );
    res.json(serial);
  } catch (err) {
    const status = err.status || 500;
    res
      .status(status)
      .json({ error: err.message || "Could not generate serial" });
  }
});

app.post("/api/credit-sales", requireAuth, async (req, res) => {
  const {
    customer_id,
    invoice_date,
    due_date,
    discount_amount,
    tax_rate,
    notes,
    serial_no,
    department_id: requested_department_id,
    allow_credit_limit_override,
    items = [],
  } = req.body;
  if (!customer_id || !due_date || !items || items.length === 0) {
    return res
      .status(400)
      .json({ error: "customer_id, due_date, and items are required" });
  }
  await ensureCustomersTable();
  const client = await pool.connect();
  try {
    await ensureInventoryAuditTables();
    await ensureInventoryPricingSchema(pool);
    await ensureJournalPostingSchema();
    await client.query("BEGIN");
    requireSalesPostingRole(req);
    let department =
      req.isManagement && requested_department_id
        ? await getDepartmentContext(client, requested_department_id)
        : await requireUserDepartment(client, req, {
            requireLocation: true,
            allowedTypes: SALES_DEPARTMENT_TYPES,
          });
    if (!department || department.is_active === false) {
      throw httpError(400, "Selected department is inactive or missing");
    }
    if (!SALES_DEPARTMENT_TYPES.includes(department.type)) {
      throw httpError(
        400,
        "Credit sales must be assigned to a selling or store department",
      );
    }
    if (!department.location_ids?.length) {
      throw httpError(
        409,
        "Selected department must be linked to a stock location",
      );
    }

    const customerRes = await client.query(
      `SELECT id, name, credit_limit, current_balance, is_active, department_id
       FROM customers
       WHERE id = $1
       FOR UPDATE`,
      [customer_id],
    );
    if (!customerRes.rows.length) {
      throw httpError(404, "Customer not found");
    }
    const customer = customerRes.rows[0];
    if (customer.is_active === false) {
      throw httpError(409, "Customer is blocked for credit sales");
    }

    if (req.isManagement && customer.department_id) {
      const customerDepartment = await getDepartmentContext(
        client,
        customer.department_id,
      );
      if (
        requested_department_id &&
        Number(customer.department_id) !== Number(department.id)
      ) {
        throw httpError(403, "Customer belongs to another department");
      }
      if (!customerDepartment || customerDepartment.is_active === false) {
        throw httpError(403, "Customer department is inactive or missing");
      }
      if (!SALES_DEPARTMENT_TYPES.includes(customerDepartment.type)) {
        throw httpError(
          403,
          "Credit customers must belong to a selling or store department",
        );
      }
      if (!customerDepartment.location_ids?.length) {
        throw httpError(
          409,
          "Customer department must be linked to at least one stock location",
        );
      }
      department = customerDepartment;
    }

    const department_id = department.id;
    const real_serial = await assignDepartmentSerial(client, {
      req,
      documentType: "credit_invoice",
      department,
      submittedSerial: serial_no,
    });
    const now = new Date();
    const locationId = Number(department.location_id);

    if (
      !req.isManagement &&
      Number(customer.department_id) !== Number(department_id)
    ) {
      throw httpError(403, "Customer belongs to another department");
    }
    if (req.isManagement && !customer.department_id) {
      await client.query(
        "UPDATE customers SET department_id = $1, updated_at = NOW() WHERE id = $2",
        [department_id, customer.id],
      );
    }

    const prepared = await prepareSaleItems(client, items, {
      locationId,
      reference: real_serial,
      performedBy: req.user?.username || "system",
      departmentType: department.type,
    });
    const totals = calculateSaleTotals({
      subtotal: prepared.subtotal,
      discount: discount_amount,
      delivery: 0,
      taxRate: tax_rate,
    });

    const newBalance = money(
      Number(customer.current_balance || 0) + totals.total,
    );
    const canOverrideCreditLimit =
      Boolean(allow_credit_limit_override) &&
      (req.isManagement || req.user?.role === "manager");
    if (
      newBalance > Number(customer.credit_limit || 0) &&
      !canOverrideCreditLimit
    ) {
      throw httpError(
        409,
        `Credit limit exceeded. Limit: ${customer.credit_limit}, new balance: ${newBalance}`,
      );
    }

    const invResult = await client.query(
      `INSERT INTO credit_invoices (serial_no, customer_id, invoice_date, due_date, subtotal, discount_amount, tax_amount, total_amount, balance_due, notes, status, department_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'current',$11) RETURNING id`,
      [
        real_serial,
        customer_id,
        invoice_date || now.toISOString().slice(0, 10),
        due_date,
        totals.subtotal,
        totals.discount,
        totals.taxAmount,
        totals.total,
        totals.total,
        notes || null,
        department_id,
      ],
    );
    const invoiceId = invResult.rows[0].id;

    for (const item of prepared.lines) {
      await client.query(
        `INSERT INTO credit_invoice_items (invoice_id, part_id, part_name, quantity, unit_price, cost_price, subtotal) VALUES ($1,$2,$3,$4,$5,$6,$7)`,
        [
          invoiceId,
          item.part_id,
          item.part_name,
          item.quantity,
          item.unit_price,
          item.cost_price,
          item.subtotal,
        ],
      );
    }

    await client.query(
      "UPDATE customers SET current_balance = current_balance + $1 WHERE id = $2",
      [totals.total, customer_id],
    );

    await postJournalEntries(
      [
        {
          date: invoice_date || now.toISOString().slice(0, 10),
          reference: real_serial,
          description: `Credit invoice ${real_serial}`,
          debit: "Accounts Receivable",
          credit: "Sales Revenue",
          amount: totals.subtotal - totals.discount,
          type: "sale",
          module: "credit",
          departmentId: department_id,
        },
        totals.taxAmount > 0 && {
          date: invoice_date || now.toISOString().slice(0, 10),
          reference: real_serial,
          description: `Tax on credit invoice ${real_serial}`,
          debit: "Accounts Receivable",
          credit: "Tax Payable",
          amount: totals.taxAmount,
          type: "tax",
          module: "credit",
          departmentId: department_id,
        },
        prepared.totalCost > 0 && {
          date: invoice_date || now.toISOString().slice(0, 10),
          reference: real_serial,
          description: `Cost of goods sold for ${real_serial}`,
          debit: "Cost of Goods Sold",
          credit: "Inventory",
          amount: prepared.totalCost,
          type: "cogs",
          module: "credit",
          departmentId: department_id,
        },
      ].filter(Boolean),
      client,
    );

    await client.query("COMMIT");

    await logActivity({
      userId: req.user.id,
      username: req.user.username,
      fullName: req.user.full_name,
      departmentId: department_id,
      action: "CREDIT_SALE",
      module: "sales",
      reference: real_serial,
      description: `Credit invoice ${real_serial}`,
      amount: totals.total,
      ip: req.ip,
    });

    res.status(201).json({
      message: "Invoice posted",
      id: invoiceId,
      serial: real_serial,
      totals,
      journal_entries: totals.taxAmount > 0 ? 3 : 2,
    });
  } catch (err) {
    await client.query("ROLLBACK");
    const status = err.status || 500;
    res.status(status).json({ error: err.message });
  } finally {
    client.release();
  }
});

app.get("/api/credit-sales", requireAuth, async (req, res) => {
  const { department_id } = req.query;
  try {
    await ensureCreditReturnTables();
    await pool.query(
      `UPDATE credit_invoices SET status='overdue' WHERE status IN ('current','partial') AND due_date < CURRENT_DATE AND balance_due > 0`,
    );

    let q = `
      SELECT ci.id, ci.serial_no, ci.customer_id, c.name AS customer_name, ci.invoice_date, ci.due_date, 
             ci.subtotal, ci.discount_amount, ci.tax_amount, ci.total_amount, ci.amount_paid, ci.balance_due, 
             COALESCE(ci.returned_amount, 0) AS returned_amount,
             COALESCE(ci.returned_cost_amount, 0) AS returned_cost_amount,
             ci.status, ci.notes, ci.department_id,
             d.name AS department_name, d.type AS department_type,
        COALESCE(
          json_agg(
            json_build_object(
              'id', cii.id,
              'part_id', cii.part_id,
              'part_name', cii.part_name,
              'quantity', cii.quantity,
              'returned_quantity', COALESCE(cii.returned_quantity, 0),
              'returnable_quantity', GREATEST(0, cii.quantity - COALESCE(cii.returned_quantity, 0)),
              'unit_price', cii.unit_price,
              'cost_price', cii.cost_price,
              'subtotal', cii.subtotal
            )
            ORDER BY cii.id
          ) FILTER (WHERE cii.id IS NOT NULL),
          '[]'
        ) AS items
      FROM credit_invoices ci
      JOIN customers c ON c.id = ci.customer_id
      LEFT JOIN credit_invoice_items cii ON cii.invoice_id = ci.id
      LEFT JOIN departments d ON d.id = ci.department_id
    `;

    const values = [],
      conditions = [];
    if (!req.isManagement) {
      if (!req.user.department_id) return res.json([]);
      values.push(req.user.department_id);
      conditions.push(`ci.department_id = $${values.length}`);
    } else if (department_id && department_id !== "all") {
      values.push(department_id);
      conditions.push(`ci.department_id = $${values.length}`);
    }

    if (conditions.length) q += ` WHERE ${conditions.join(" AND ")}`;
    q += ` GROUP BY ci.id, c.name, d.name, d.type ORDER BY ci.invoice_date DESC, ci.id DESC`;

    res.json((await pool.query(q, values)).rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/credit-sales/:id/return", requireAuth, async (req, res) => {
  const { id } = req.params;
  const { items = [], full_return = false, return_date, notes } = req.body;
  const client = await pool.connect();

  try {
    await requireSalesReturnPermission(client, req);
    await ensureCreditReturnTables();
    await ensureInventoryAuditTables();
    await ensureInventoryPricingSchema(pool);
    await ensureJournalPostingSchema();
    await client.query("BEGIN");

    const invoiceRes = await client.query(
      `SELECT ci.*, c.name AS customer_name
       FROM credit_invoices ci
       JOIN customers c ON c.id = ci.customer_id
       WHERE ci.id = $1
       FOR UPDATE`,
      [id],
    );
    if (!invoiceRes.rows.length) throw httpError(404, "Invoice not found");
    const invoice = invoiceRes.rows[0];
    if (!req.isManagement) {
      if (
        !req.user.department_id ||
        Number(invoice.department_id) !== Number(req.user.department_id)
      ) {
        throw httpError(403, "Invoice belongs to another department");
      }
    }
    if (invoice.status === "written_off") {
      throw httpError(
        409,
        "Written-off invoices must be reviewed before return",
      );
    }

    const invoiceItemsRes = await client.query(
      `SELECT id, invoice_id, part_id, part_name, quantity, unit_price, cost_price,
              subtotal, COALESCE(returned_quantity, 0) AS returned_quantity
       FROM credit_invoice_items
       WHERE invoice_id = $1
       ORDER BY id
       FOR UPDATE`,
      [id],
    );
    const invoiceItems = invoiceItemsRes.rows;
    if (!invoiceItems.length)
      throw httpError(409, "Invoice has no returnable items");

    const requested = new Map();
    if (full_return) {
      for (const line of invoiceItems) {
        const returnable = money(
          Number(line.quantity) - Number(line.returned_quantity || 0),
        );
        if (returnable > 0) requested.set(Number(line.id), returnable);
      }
    } else if (Array.isArray(items)) {
      for (const raw of items) {
        const itemId = Number(raw.invoice_item_id || raw.id);
        if (!Number.isInteger(itemId) || itemId <= 0) {
          throw httpError(
            400,
            "Each return line must reference an invoice item",
          );
        }
        const qty = positiveQuantity(raw.quantity);
        requested.set(itemId, money((requested.get(itemId) || 0) + qty));
      }
    }

    if (requested.size === 0) {
      throw httpError(400, "Select at least one item quantity to return");
    }

    const subtotalBase = money(invoice.subtotal || 0);
    const discountTotal = money(invoice.discount_amount || 0);
    const taxTotal = money(invoice.tax_amount || 0);
    const returnLines = [];
    let returnRevenue = 0;
    let returnTax = 0;
    let returnTotal = 0;
    let returnCost = 0;

    for (const [itemId, qty] of requested.entries()) {
      const line = invoiceItems.find((x) => Number(x.id) === Number(itemId));
      if (!line) throw httpError(404, `Invoice item ${itemId} not found`);
      const soldQty = Number(line.quantity || 0);
      const alreadyReturned = Number(line.returned_quantity || 0);
      const returnable = money(soldQty - alreadyReturned);
      if (returnable <= 0) {
        throw httpError(
          409,
          `${line.part_name} has already been fully returned`,
        );
      }
      if (qty > returnable) {
        throw httpError(
          400,
          `Return quantity for ${line.part_name} exceeds remaining quantity (${returnable})`,
        );
      }

      const lineSubtotal = money(qty * Number(line.unit_price || 0));
      const allocationRatio =
        subtotalBase > 0 ? lineSubtotal / subtotalBase : 0;
      const lineDiscount = money(discountTotal * allocationRatio);
      const lineRevenue = money(lineSubtotal - lineDiscount);
      const lineTax = money(taxTotal * allocationRatio);
      const lineTotal = money(lineRevenue + lineTax);
      const lineCost = money(qty * Number(line.cost_price || 0));

      returnRevenue = money(returnRevenue + lineRevenue);
      returnTax = money(returnTax + lineTax);
      returnTotal = money(returnTotal + lineTotal);
      returnCost = money(returnCost + lineCost);
      returnLines.push({
        invoice_item_id: itemId,
        part_id: line.part_id,
        part_name: line.part_name,
        quantity: qty,
        unit_price: money(line.unit_price || 0),
        cost_price: money(line.cost_price || 0),
        subtotal: lineSubtotal,
        revenue_amount: lineRevenue,
        tax_amount: lineTax,
        total_amount: lineTotal,
        cost_amount: lineCost,
      });
    }

    if (returnTotal <= 0)
      throw httpError(400, "Return amount must be positive");

    const returnedDate = return_date || todaySql();
    if (Number.isNaN(Date.parse(returnedDate))) {
      throw httpError(400, "Return date is invalid");
    }
    const balanceDue = money(invoice.balance_due || 0);
    const arReduction = money(Math.min(balanceDue, returnTotal));
    const refundLiability = money(returnTotal - arReduction);
    const returnDepartment = await getDepartmentContext(
      client,
      invoice.department_id || req.user.department_id,
    );
    if (!returnDepartment) throw httpError(400, "Return department is missing");
    const returnNo = await assignDepartmentSerial(client, {
      req,
      documentType: "credit_return",
      department: returnDepartment,
      submittedSerial: null,
    });

    const returnRes = await client.query(
      `INSERT INTO credit_returns
         (return_no, invoice_id, customer_id, return_date, total_amount,
          revenue_amount, tax_amount, cost_amount, ar_reduction, refund_liability,
          notes, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
       RETURNING id`,
      [
        returnNo,
        id,
        invoice.customer_id,
        returnedDate,
        returnTotal,
        returnRevenue,
        returnTax,
        returnCost,
        arReduction,
        refundLiability,
        notes || null,
        req.user?.username || "system",
      ],
    );
    const returnId = returnRes.rows[0].id;
    const locationId = await getDepartmentLocationId(
      client,
      invoice.department_id || req.user.department_id,
    );

    for (const line of returnLines) {
      await client.query(
        `INSERT INTO credit_return_items
           (return_id, invoice_item_id, part_id, part_name, quantity, unit_price,
            cost_price, subtotal, revenue_amount, tax_amount, cost_amount)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [
          returnId,
          line.invoice_item_id,
          line.part_id,
          line.part_name,
          line.quantity,
          line.unit_price,
          line.cost_price,
          line.subtotal,
          line.revenue_amount,
          line.tax_amount,
          line.cost_amount,
        ],
      );
      await client.query(
        `UPDATE credit_invoice_items
         SET returned_quantity = returned_quantity + $1
         WHERE id = $2`,
        [line.quantity, line.invoice_item_id],
      );
      if (line.part_id) {
        await client.query(
          "UPDATE inventory SET quantity = quantity + $1 WHERE id = $2",
          [line.quantity, line.part_id],
        );
        if (locationId) {
          await client.query(
            `INSERT INTO stock_levels (part_id, location_id, quantity)
             VALUES ($1, $2, $3)
             ON CONFLICT (part_id, location_id)
             DO UPDATE SET
               quantity = stock_levels.quantity + $3,
               updated_at = NOW()`,
            [line.part_id, locationId, line.quantity],
          );
        }
        await client.query(
          `INSERT INTO stock_movements
             (part_id, location_id, change_qty, reason, reference, performed_by)
           VALUES ($1, $2, $3, 'Credit Return', $4, $5)`,
          [
            line.part_id,
            locationId,
            line.quantity,
            returnNo,
            req.user?.username || "system",
          ],
        );
      }
    }

    const requestQtyByItem = new Map(
      returnLines.map((line) => [
        Number(line.invoice_item_id),
        Number(line.quantity),
      ]),
    );
    const allReturned = invoiceItems.every((line) => {
      const afterReturn =
        Number(line.returned_quantity || 0) +
        Number(requestQtyByItem.get(Number(line.id)) || 0);
      return afterReturn + 0.000001 >= Number(line.quantity || 0);
    });
    const newBalance = money(Math.max(0, balanceDue - returnTotal));
    const dueDate = invoice.due_date ? new Date(invoice.due_date) : null;
    const isOverdue =
      dueDate && dueDate < new Date(`${todaySql()}T00:00:00.000Z`);
    const newStatus = allReturned
      ? "returned"
      : newBalance <= 0
        ? "paid"
        : isOverdue
          ? "overdue"
          : "partial";

    await client.query(
      `UPDATE credit_invoices
       SET returned_amount = COALESCE(returned_amount, 0) + $1,
           returned_cost_amount = COALESCE(returned_cost_amount, 0) + $2,
           balance_due = $3,
           status = $4
       WHERE id = $5`,
      [returnTotal, returnCost, newBalance, newStatus, id],
    );
    if (arReduction > 0) {
      await client.query(
        `UPDATE customers
         SET current_balance = GREATEST(0, current_balance - $1)
         WHERE id = $2`,
        [arReduction, invoice.customer_id],
      );
    }

    const arRatio = returnTotal > 0 ? arReduction / returnTotal : 0;
    const liabilityRatio = returnTotal > 0 ? refundLiability / returnTotal : 0;
    await postJournalEntries(
      [
        arReduction > 0 && {
          date: returnedDate,
          reference: returnNo,
          description: `Sales return for invoice ${invoice.serial_no}`,
          debit: "Sales Returns and Allowances",
          credit: "Accounts Receivable",
          amount: returnRevenue * arRatio,
          type: "sales_return",
          module: "credit",
          departmentId: invoice.department_id,
        },
        arReduction > 0 &&
          returnTax > 0 && {
            date: returnedDate,
            reference: returnNo,
            description: `Tax reversal for invoice ${invoice.serial_no}`,
            debit: "Tax Payable",
            credit: "Accounts Receivable",
            amount: returnTax * arRatio,
            type: "tax_return",
            module: "credit",
            departmentId: invoice.department_id,
          },
        refundLiability > 0 && {
          date: returnedDate,
          reference: returnNo,
          description: `Refund liability for invoice ${invoice.serial_no}`,
          debit: "Sales Returns and Allowances",
          credit: "Customer Refund Liability",
          amount: returnRevenue * liabilityRatio,
          type: "sales_return",
          module: "credit",
          departmentId: invoice.department_id,
        },
        refundLiability > 0 &&
          returnTax > 0 && {
            date: returnedDate,
            reference: returnNo,
            description: `Tax reversal to refund liability for ${invoice.serial_no}`,
            debit: "Tax Payable",
            credit: "Customer Refund Liability",
            amount: returnTax * liabilityRatio,
            type: "tax_return",
            module: "credit",
            departmentId: invoice.department_id,
          },
        returnCost > 0 && {
          date: returnedDate,
          reference: returnNo,
          description: `Inventory returned from invoice ${invoice.serial_no}`,
          debit: "Inventory",
          credit: "Cost of Goods Sold",
          amount: returnCost,
          type: "cogs_return",
          module: "credit",
          departmentId: invoice.department_id,
        },
      ].filter(Boolean),
      client,
    );

    await client.query("COMMIT");
    await logActivity({
      userId: req.user.id,
      username: req.user.username,
      fullName: req.user.full_name,
      departmentId: invoice.department_id || req.user.department_id,
      action: "CREDIT_RETURN",
      module: "sales",
      reference: returnNo,
      description: `Credit return for ${invoice.serial_no}`,
      amount: returnTotal,
      ip: req.ip,
    });

    res.status(201).json({
      message: "Credit return posted",
      return_no: returnNo,
      invoice_id: Number(id),
      total_amount: returnTotal,
      revenue_amount: returnRevenue,
      tax_amount: returnTax,
      cost_amount: returnCost,
      ar_reduction: arReduction,
      refund_liability: refundLiability,
      balance_due: newBalance,
      status: newStatus,
    });
  } catch (err) {
    await client.query("ROLLBACK");
    const status = err.status || 500;
    res.status(status).json({ error: err.message });
  } finally {
    client.release();
  }
});

app.post("/api/credit-sales/:id/payment", requireAuth, async (req, res) => {
  const { id } = req.params;
  const { amount, payment_method, reference, notes, payment_date } = req.body;
  const client = await pool.connect();

  try {
    await ensureJournalPostingSchema();
    await client.query("BEGIN");
    const payAmount = money(amount);
    if (payAmount <= 0) throw httpError(400, "Payment amount must be positive");

    const invoiceRes = await client.query(
      `SELECT ci.*, c.name AS customer_name
       FROM credit_invoices ci
       JOIN customers c ON c.id = ci.customer_id
       WHERE ci.id = $1
       FOR UPDATE`,
      [id],
    );
    if (!invoiceRes.rows.length) throw httpError(404, "Invoice not found");
    const invoice = invoiceRes.rows[0];
    if (!req.isManagement) {
      if (
        !req.user.department_id ||
        Number(invoice.department_id) !== Number(req.user.department_id)
      ) {
        throw httpError(403, "Invoice belongs to another department");
      }
    }
    const balanceDue = money(invoice.balance_due);
    if (balanceDue <= 0) throw httpError(409, "Invoice is already settled");
    if (payAmount > balanceDue) {
      throw httpError(400, `Payment exceeds balance due (${balanceDue})`);
    }

    const receiptDepartment = await getDepartmentContext(
      client,
      invoice.department_id || req.user.department_id,
    );
    if (!receiptDepartment)
      throw httpError(400, "Receipt department is missing");
    const receiptRef = await assignDepartmentSerial(client, {
      req,
      documentType: "credit_receipt",
      department: receiptDepartment,
      submittedSerial: reference,
    });
    const paidDate = payment_date || todaySql();
    await client.query(
      `INSERT INTO credit_payments
         (invoice_id, amount, payment_date, payment_method, reference, notes)
       VALUES ($1,$2,$3,$4,$5,$6)`,
      [
        id,
        payAmount,
        paidDate,
        payment_method || "cash",
        receiptRef,
        notes || null,
      ],
    );

    const newPaid = money(Number(invoice.amount_paid || 0) + payAmount);
    const newBalance = money(balanceDue - payAmount);
    const newStatus = newBalance === 0 ? "paid" : "partial";
    await client.query(
      `UPDATE credit_invoices
       SET amount_paid = $1,
           balance_due = $2,
           status = $3
       WHERE id = $4`,
      [newPaid, newBalance, newStatus, id],
    );
    await client.query(
      `UPDATE customers
       SET current_balance = GREATEST(0, current_balance - $1)
       WHERE id = $2`,
      [payAmount, invoice.customer_id],
    );

    await postJournalEntries(
      [
        {
          date: paidDate,
          reference: receiptRef,
          description: `Receipt for invoice ${invoice.serial_no}`,
          debit: payment_method === "bank_transfer" ? "Bank" : "Cash on Hand",
          credit: "Accounts Receivable",
          amount: payAmount,
          type: "receipt",
          module: "credit",
          departmentId: invoice.department_id,
        },
      ],
      client,
    );

    await client.query("COMMIT");
    await logActivity({
      userId: req.user.id,
      username: req.user.username,
      fullName: req.user.full_name,
      departmentId: req.user.department_id,
      action: "CREDIT_PAYMENT",
      module: "sales",
      reference: receiptRef,
      description: `Payment received for ${invoice.serial_no}`,
      amount: payAmount,
      ip: req.ip,
    });

    res.status(201).json({
      message: "Payment posted",
      reference: receiptRef,
      amount: payAmount,
      balance_due: newBalance,
      status: newStatus,
    });
  } catch (err) {
    await client.query("ROLLBACK");
    const status = err.status || 500;
    res.status(status).json({ error: err.message });
  } finally {
    client.release();
  }
});

app.post("/api/credit-sales/:id/writeoff", requireAuth, async (req, res) => {
  const { id } = req.params;
  const client = await pool.connect();

  try {
    await ensureJournalPostingSchema();
    await client.query("BEGIN");
    const invoiceRes = await client.query(
      `SELECT ci.*, c.name AS customer_name
       FROM credit_invoices ci
       JOIN customers c ON c.id = ci.customer_id
       WHERE ci.id = $1
       FOR UPDATE`,
      [id],
    );
    if (!invoiceRes.rows.length) throw httpError(404, "Invoice not found");
    const invoice = invoiceRes.rows[0];
    if (!req.isManagement) {
      if (
        !req.user.department_id ||
        Number(invoice.department_id) !== Number(req.user.department_id)
      ) {
        throw httpError(403, "Invoice belongs to another department");
      }
    }
    const balanceDue = money(invoice.balance_due);
    if (balanceDue <= 0) throw httpError(409, "Invoice has no open balance");

    await client.query(
      `UPDATE credit_invoices
       SET balance_due = 0,
           status = 'written_off'
       WHERE id = $1`,
      [id],
    );
    await client.query(
      `UPDATE customers
       SET current_balance = GREATEST(0, current_balance - $1)
       WHERE id = $2`,
      [balanceDue, invoice.customer_id],
    );

    await postJournalEntries(
      [
        {
          date: todaySql(),
          reference: `WO-${invoice.serial_no}`,
          description: `Write-off for invoice ${invoice.serial_no}`,
          debit: "Bad Debt Expense",
          credit: "Accounts Receivable",
          amount: balanceDue,
          type: "writeoff",
          module: "credit",
          departmentId: invoice.department_id,
        },
      ],
      client,
    );

    await client.query("COMMIT");
    await logActivity({
      userId: req.user.id,
      username: req.user.username,
      fullName: req.user.full_name,
      departmentId: req.user.department_id,
      action: "WRITE_OFF",
      module: "sales",
      reference: invoice.serial_no,
      description: `Wrote off invoice ${invoice.serial_no}`,
      amount: balanceDue,
      ip: req.ip,
    });

    res.json({
      message: "Invoice written off",
      amount: balanceDue,
      status: "written_off",
    });
  } catch (err) {
    await client.query("ROLLBACK");
    const status = err.status || 500;
    res.status(status).json({ error: err.message });
  } finally {
    client.release();
  }
});
// ================================================================
app.put("/api/inventory/:id", requireAuth, async (req, res) => {
  requireInventoryAlterRole(req);
  const partId = Number(req.params.id);
  if (!Number.isInteger(partId) || partId <= 0) {
    return res.status(400).json({ error: "Invalid inventory id" });
  }

  const {
    serial_no,
    part_name,
    item_group,
    part_number,
    brand,
    unit,
    cost_price,
    cost_two_price,
    selling_price,
    quantity,
    location_id,
  } = req.body;

  const client = await pool.connect();
  try {
    await ensureInventoryPricingSchema(client);
    await client.query("BEGIN");

    const beforeRes = await client.query(
      `SELECT id, serial_no, part_name, item_group, part_number, brand, unit,
              quantity, cost_price, cost_two_price, selling_price
       FROM inventory
       WHERE id = $1
       FOR UPDATE`,
      [partId],
    );
    if (!beforeRes.rows.length)
      throw httpError(404, "Inventory item not found");
    const before = beforeRes.rows[0];

    if (!part_name?.trim()) throw httpError(400, "Description is required");
    const nextQty = Number(quantity);
    if (!Number.isFinite(nextQty) || nextQty < 0) {
      throw httpError(400, "Quantity must be zero or greater");
    }
    const department = req.user?.department_id
      ? await getDepartmentContext(client, req.user.department_id)
      : null;
    const canEditCostOne =
      req.user.role === "admin" || department?.type === "store";
    const nextCostOne = canEditCostOne
      ? money(cost_price)
      : money(before.cost_price);
    const nextCostTwo = money(cost_two_price);
    const nextSelling = money(selling_price);
    if (nextCostOne < 0 || nextCostTwo < 0 || nextSelling < 0) {
      throw httpError(400, "Prices cannot be negative");
    }

    const effectiveLocationId = location_id ? Number(location_id) : null;
    if (
      effectiveLocationId &&
      !req.isManagement &&
      department?.location_ids?.length
    ) {
      if (!department.location_ids.includes(effectiveLocationId)) {
        throw httpError(
          403,
          "Managers can only adjust their own department location",
        );
      }
    }

    const afterRes = await client.query(
      `UPDATE inventory
       SET serial_no = $1,
           part_name = $2,
           item_group = $3,
           part_number = $4,
           brand = $5,
           unit = $6,
           quantity = $7,
           cost_price = $8,
           cost_two_price = $9,
           selling_price = $10
       WHERE id = $11
       RETURNING id, serial_no, part_name, item_group, part_number, brand, unit,
                 quantity, cost_price, cost_two_price, selling_price`,
      [
        cleanOptionalText(serial_no),
        part_name.trim().toUpperCase(),
        cleanOptionalText(item_group),
        cleanOptionalText(part_number),
        cleanOptionalText(brand),
        cleanOptionalText(unit) || "PC",
        nextQty,
        nextCostOne,
        nextCostTwo,
        nextSelling,
        partId,
      ],
    );
    const after = afterRes.rows[0];

    if (effectiveLocationId) {
      const stockBefore = await client.query(
        `SELECT quantity
         FROM stock_levels
         WHERE part_id = $1 AND location_id = $2
         FOR UPDATE`,
        [partId, effectiveLocationId],
      );
      const previousQuantity = Number(stockBefore.rows[0]?.quantity || 0);
      const changeQuantity = nextQty - previousQuantity;
      await client.query(
        `INSERT INTO stock_levels (part_id, location_id, quantity, min_reorder_level)
         VALUES ($1, $2, $3, 5)
         ON CONFLICT (part_id, location_id)
         DO UPDATE SET quantity = EXCLUDED.quantity, updated_at = NOW()`,
        [partId, effectiveLocationId, nextQty],
      );
      if (changeQuantity !== 0) {
        await client.query(
          `INSERT INTO stock_movements
             (part_id, location_id, change_qty, reason, reference, performed_by)
           VALUES ($1, $2, $3, 'Adjustment', $4, $5)`,
          [
            partId,
            effectiveLocationId,
            changeQuantity,
            `ALT-${partId}`,
            req.user.username,
          ],
        );
      }
    }

    const labels = {
      serial_no: "Serial No",
      part_name: "Description",
      item_group: "Group",
      part_number: "P. Number",
      brand: "Brand",
      unit: "Unit",
      quantity: "Quantity",
      cost_price: "C.1 Price",
      cost_two_price: "C.2 Price",
      selling_price: "S. Price",
    };
    const changes = changedFields(before, after, labels);
    if (changes.length) {
      const departmentName = department?.name || "Management";
      const message = `${req.user.full_name || req.user.username} changed ${after.part_name}: ${changes
        .map((change) => change.label)
        .join(", ")}`;
      await client.query(
        `INSERT INTO inventory_change_messages
           (part_id, part_name, changed_by_user_id, changed_by_username,
            changed_by_full_name, department_id, department_name, changes, message)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8::jsonb,$9)`,
        [
          partId,
          after.part_name,
          req.user.id,
          req.user.username,
          req.user.full_name,
          req.user.department_id || department?.id || null,
          departmentName,
          JSON.stringify(changes),
          message,
        ],
      );
    }

    await client.query("COMMIT");
    res.json(after);
  } catch (err) {
    await client.query("ROLLBACK");
    console.error("inventory PUT:", err);
    const status = err.status || 500;
    res
      .status(status)
      .json({ error: err.message || "Failed to update inventory" });
  } finally {
    client.release();
  }
});

app.get(
  "/api/inventory-change-messages",
  requireAuth,
  requireAdmin,
  async (req, res) => {
    try {
      await ensureInventoryPricingSchema(pool);
      const limit = Math.min(Number(req.query.limit) || 20, 100);
      const { rows } = await pool.query(
        `SELECT id, part_id, part_name, changed_by_username, changed_by_full_name,
              department_id, department_name, changes, message, created_at
       FROM inventory_change_messages
       ORDER BY created_at DESC
       LIMIT $1`,
        [limit],
      );
      res.json(rows);
    } catch (err) {
      console.error("inventory change messages GET:", err);
      const status = err.status || 500;
      res
        .status(status)
        .json({ error: err.message || "Failed to fetch inventory messages" });
    }
  },
);

// INVENTORY ROUTES (UPDATED — location-aware)
// ================================================================

// GET /api/inventory?location_id=X&search=Y&page=1
//   No location_id → returns all items with total quantities
//   With location_id → returns items with quantities at that location
app.get("/api/inventory/summary", requireAuth, async (req, res) => {
  try {
    await ensureInventoryPricingSchema(pool);
    const locationIds = await scopedLocationIds(pool, req);
    const summary = locationIds?.length
      ? await pool.query(
          `SELECT COUNT(*) AS total_items,
                  COALESCE(SUM(sl.quantity * i.cost_price), 0) AS total_value
           FROM stock_levels sl
           JOIN inventory i ON i.id = sl.part_id
           WHERE sl.location_id = ANY($1::int[])`,
          [locationIds],
        )
      : await pool.query(`
          SELECT COUNT(*) as total_items, SUM(quantity * cost_price) as total_value
          FROM inventory
        `);
    res.json(summary.rows[0]);
  } catch (err) {
    const status = err.status || 500;
    res.status(status).json({ error: err.message || "Server Error" });
  }
});

app.get("/api/inventory/search-for-sale", requireAuth, async (req, res) => {
  try {
    await ensureInventoryPricingSchema(pool);
    await backfillLegacyInventoryStock();
    const { query, department_id } = req.query;
    const includeZeroStock = req.query.include_zero === "true";
    const pattern = normalizeStockSearch(query);
    if (
      !pattern &&
      String(query || "").trim() !== "*" &&
      String(query || "").trim() !== "%"
    ) {
      return res.json([]);
    }
    const selectedDepartment =
      req.isManagement && department_id && department_id !== "all"
        ? await getDepartmentContext(pool, department_id)
        : null;
    if (
      req.isManagement &&
      department_id &&
      department_id !== "all" &&
      !selectedDepartment
    ) {
      throw httpError(404, "Department not found");
    }
    const department = req.user?.department_id
      ? await getDepartmentContext(pool, req.user.department_id)
      : null;
    const departmentType =
      selectedDepartment?.type || department?.type || "selling";
    const locationId = includeZeroStock
      ? null
      : selectedDepartment?.location_id
        ? Number(selectedDepartment.location_id)
        : await scopedLocationId(pool, req);
    const searchConditions = [];
    const searchParams = [];
    addStockSearchCondition(searchConditions, searchParams, "i", query);
    const result = locationId
      ? searchConditions.length
        ? await pool.query(
            `SELECT ${inventorySelectFields({ includeCostOne: departmentType === "store" || req.isManagement })},
                  COALESCE(sl.quantity, 0) AS quantity,
                  CASE WHEN $${searchParams.length + 2} = 'store'
                    THEN i.cost_two_price ELSE i.selling_price END AS sale_price,
                  CASE WHEN $${searchParams.length + 2} = 'store'
                    THEN i.cost_price ELSE i.cost_two_price END AS department_cost_price
           FROM inventory i
           LEFT JOIN stock_levels sl
             ON sl.part_id = i.id AND sl.location_id = $${searchParams.length + 1}
           WHERE ${searchConditions.join(" AND ")}
             AND COALESCE(sl.quantity, 0) > 0
           ORDER BY i.part_name ASC
           LIMIT 50`,
            [...searchParams, locationId, departmentType],
          )
        : await pool.query(
            `SELECT ${inventorySelectFields({ includeCostOne: departmentType === "store" || req.isManagement })},
                    COALESCE(sl.quantity, 0) AS quantity,
                    CASE WHEN $2 = 'store'
                      THEN i.cost_two_price ELSE i.selling_price END AS sale_price,
                    CASE WHEN $2 = 'store'
                      THEN i.cost_price ELSE i.cost_two_price END AS department_cost_price
             FROM inventory i
             LEFT JOIN stock_levels sl
               ON sl.part_id = i.id AND sl.location_id = $1
             WHERE COALESCE(sl.quantity, 0) > 0
             ORDER BY i.part_name ASC
             LIMIT 50`,
            [locationId, departmentType],
          )
      : searchConditions.length
        ? await pool.query(
            `SELECT ${inventorySelectFields({ includeCostOne: departmentType === "store" || req.isManagement })},
                    i.quantity,
                    CASE WHEN $${searchParams.length + 1} = 'store'
                      THEN i.cost_two_price ELSE i.selling_price END AS sale_price,
                    CASE WHEN $${searchParams.length + 1} = 'store'
                      THEN i.cost_price ELSE i.cost_two_price END AS department_cost_price
             FROM inventory i
             WHERE ${searchConditions.join(" AND ")}
             ORDER BY part_name ASC LIMIT 50`,
            [...searchParams, departmentType],
          )
        : await pool.query(
            `SELECT ${inventorySelectFields({ includeCostOne: departmentType === "store" || req.isManagement })},
                    i.quantity,
                    CASE WHEN $1 = 'store'
                      THEN i.cost_two_price ELSE i.selling_price END AS sale_price,
                    CASE WHEN $1 = 'store'
                      THEN i.cost_price ELSE i.cost_two_price END AS department_cost_price
             FROM inventory i
             ORDER BY part_name ASC LIMIT 50`,
            [departmentType],
          );
    res.json(
      result.rows.map((row) => ({
        ...row,
        cost_price: row.department_cost_price,
        selling_price: row.sale_price,
        cost_one_price: row.cost_price,
      })),
    );
  } catch (err) {
    const status = err.status || 500;
    res
      .status(status)
      .json({ error: err.message || "Database Error during search" });
  }
});

// ================================================================
// ACCOUNTING HELPERS
// ================================================================
function httpError(status, message) {
  const err = new Error(message);
  err.status = status;
  return err;
}

function money(value) {
  const n = Number(value);
  if (!Number.isFinite(n)) return 0;
  return Math.round((n + Number.EPSILON) * 100) / 100;
}

const INTERNAL_TRANSFER_ACCOUNTING_SETTING =
  "internal_transfer_accounting_enabled";
const STORE_SALES_PERMISSION_MIGRATION_KEY =
  "store_sales_permissions_enabled";

let appSettingsTableReady = false;

async function ensureAppSettingsTable(db = pool) {
  if (appSettingsTableReady && db === pool) return;
  await db.query(`
    CREATE TABLE IF NOT EXISTS app_settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL,
      updated_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);
  if (db === pool) appSettingsTableReady = true;
}

function parseSettingValue(value, fallback) {
  if (value === undefined || value === null) return fallback;
  if (typeof fallback === "boolean") {
    if (typeof value === "boolean") return value;
    const normalized = String(value).trim().toLowerCase();
    if (["true", "1", "yes", "on"].includes(normalized)) return true;
    if (["false", "0", "no", "off"].includes(normalized)) return false;
  }
  try {
    return JSON.parse(value);
  } catch {
    return value;
  }
}

async function getAppSetting(db, key, fallback) {
  await ensureAppSettingsTable(db);
  const { rows } = await db.query(
    "SELECT value FROM app_settings WHERE key = $1",
    [key],
  );
  return rows.length ? parseSettingValue(rows[0].value, fallback) : fallback;
}

async function internalTransferAccountingEnabled(db = pool) {
  return Boolean(
    await getAppSetting(db, INTERNAL_TRANSFER_ACCOUNTING_SETTING, true),
  );
}

async function migrateStoreSalesPermissions(db = pool) {
  await ensureAppSettingsTable(db);
  const marker = await db.query(
    "SELECT 1 FROM app_settings WHERE key = $1 LIMIT 1",
    [STORE_SALES_PERMISSION_MIGRATION_KEY],
  );
  if (marker.rows.length) return;

  const permissionsRes = await db.query(
    "SELECT value FROM app_settings WHERE key = 'permissions'",
  );
  if (permissionsRes.rows.length) {
    const permissions = parseSettingValue(permissionsRes.rows[0].value, {});
    if (permissions && typeof permissions === "object") {
      permissions.store = {
        ...(permissions.store || {}),
        cashier: true,
        cash_sales: true,
        credit_sales: true,
      };
      await db.query(
        `INSERT INTO app_settings (key, value, updated_at)
         VALUES ('permissions', $1, NOW())
         ON CONFLICT (key) DO UPDATE SET
           value = EXCLUDED.value,
           updated_at = NOW()`,
        [JSON.stringify(permissions)],
      );
    }
  }

  await db.query(
    `INSERT INTO app_settings (key, value, updated_at)
     VALUES ($1, 'true', NOW())
     ON CONFLICT (key) DO UPDATE SET
       value = EXCLUDED.value,
       updated_at = NOW()`,
    [STORE_SALES_PERMISSION_MIGRATION_KEY],
  );
}

let inventoryPricingSchemaReady = false;

async function ensureInventoryPricingSchema(db = pool) {
  if (inventoryPricingSchemaReady) return;
  if (db !== pool) {
    await ensureInventoryPricingSchema(pool);
    return;
  }

  await db.query(`
    ALTER TABLE inventory
      ADD COLUMN IF NOT EXISTS serial_no TEXT,
      ADD COLUMN IF NOT EXISTS item_group TEXT,
      ADD COLUMN IF NOT EXISTS part_number TEXT,
      ADD COLUMN IF NOT EXISTS brand TEXT,
      ADD COLUMN IF NOT EXISTS cost_two_price DECIMAL(15, 2) NOT NULL DEFAULT 0
  `);
  await db.query(`
    UPDATE inventory
    SET cost_two_price = COALESCE(NULLIF(cost_two_price, 0), selling_price, cost_price, 0)
    WHERE cost_two_price IS NULL OR cost_two_price = 0
  `);
  await db.query(`
    ALTER TABLE transfers
      ADD COLUMN IF NOT EXISTS unit_cost DECIMAL(15, 2) NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS transfer_amount DECIMAL(15, 2) NOT NULL DEFAULT 0,
      ADD COLUMN IF NOT EXISTS from_department_id INTEGER REFERENCES departments(id),
      ADD COLUMN IF NOT EXISTS to_department_id INTEGER REFERENCES departments(id),
      ADD COLUMN IF NOT EXISTS requested_by_department_id INTEGER REFERENCES departments(id),
      ADD COLUMN IF NOT EXISTS approved_quantity DECIMAL(15, 2),
      ADD COLUMN IF NOT EXISTS approved_by TEXT,
      ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS rejected_by TEXT,
      ADD COLUMN IF NOT EXISTS rejected_at TIMESTAMPTZ,
      ADD COLUMN IF NOT EXISTS confirmed_at TIMESTAMPTZ
  `);
  await db.query(`
    CREATE TABLE IF NOT EXISTS internal_transfer_ledger (
      id SERIAL PRIMARY KEY,
      transfer_id INTEGER REFERENCES transfers(id) ON DELETE CASCADE,
      reference TEXT NOT NULL UNIQUE,
      from_department_id INTEGER REFERENCES departments(id),
      to_department_id INTEGER REFERENCES departments(id),
      part_id INTEGER REFERENCES inventory(id),
      quantity DECIMAL(15, 2) NOT NULL,
      unit_cost DECIMAL(15, 2) NOT NULL,
      amount DECIMAL(15, 2) NOT NULL,
      status TEXT NOT NULL DEFAULT 'in_transit',
      accounting_enabled BOOLEAN NOT NULL DEFAULT true,
      accounting_posted_at TIMESTAMPTZ,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      confirmed_at TIMESTAMPTZ
    )
  `);
  await db.query(`
    ALTER TABLE internal_transfer_ledger
      ADD COLUMN IF NOT EXISTS accounting_enabled BOOLEAN NOT NULL DEFAULT true,
      ADD COLUMN IF NOT EXISTS accounting_posted_at TIMESTAMPTZ
  `);
  await db.query(`
    CREATE INDEX IF NOT EXISTS idx_internal_transfer_ledger_departments
    ON internal_transfer_ledger (from_department_id, to_department_id)
  `);
  await db.query(`
    CREATE TABLE IF NOT EXISTS inventory_change_messages (
      id SERIAL PRIMARY KEY,
      part_id INTEGER REFERENCES inventory(id) ON DELETE SET NULL,
      part_name TEXT,
      changed_by_user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
      changed_by_username TEXT,
      changed_by_full_name TEXT,
      department_id INTEGER REFERENCES departments(id) ON DELETE SET NULL,
      department_name TEXT,
      changes JSONB NOT NULL DEFAULT '[]'::jsonb,
      message TEXT NOT NULL,
      created_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);
  await db.query(`
    CREATE INDEX IF NOT EXISTS idx_inventory_change_messages_created
    ON inventory_change_messages (created_at DESC)
  `);

  inventoryPricingSchemaReady = true;
}

function salePricingForDepartment(part, departmentType) {
  const c1 = money(part.cost_price);
  const c2 = money(part.cost_two_price || part.selling_price || c1);
  const retail = money(part.selling_price || c2);
  if (departmentType === "store") {
    return { costPrice: c1, defaultUnitPrice: c2 };
  }
  return { costPrice: c2, defaultUnitPrice: retail };
}

function inventorySelectFields({ includeCostOne = true } = {}) {
  return `
    i.id,
    COALESCE(i.serial_no, i.id::text) AS serial_no,
    i.part_name,
    i.part_name AS description,
    i.item_group,
    i.part_number,
    i.brand,
    i.unit,
    ${includeCostOne ? "i.cost_price," : "NULL::numeric AS cost_price,"}
    i.cost_two_price,
    i.cost_two_price AS c2_price,
    i.selling_price
  `;
}

function requireInventoryAlterRole(req) {
  if (!["admin", "manager"].includes(req.user?.role)) {
    throw httpError(403, "Only department managers can alter inventory");
  }
}

function cleanOptionalText(value) {
  const text = String(value ?? "").trim();
  return text || null;
}

function changedFields(before, after, labels) {
  const changes = [];
  for (const [field, label] of Object.entries(labels)) {
    const oldValue = before[field] == null ? "" : String(before[field]);
    const newValue = after[field] == null ? "" : String(after[field]);
    if (oldValue !== newValue)
      changes.push({ field, label, oldValue, newValue });
  }
  return changes;
}

function positiveQuantity(value) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) {
    throw httpError(400, "Quantity must be positive");
  }
  return n;
}

function todaySql() {
  return new Date().toISOString().slice(0, 10);
}

function normalizeTaxRate(value) {
  const n = Number(value || 0);
  if (!Number.isFinite(n) || n < 0) throw httpError(400, "Tax rate is invalid");
  return n > 1 ? n / 100 : n;
}

function calculateSaleTotals({
  subtotal,
  discount = 0,
  delivery = 0,
  taxRate = 0,
}) {
  const cleanSubtotal = money(subtotal);
  const cleanDiscount = money(discount);
  const cleanDelivery = money(delivery);
  if (cleanDiscount < 0 || cleanDelivery < 0) {
    throw httpError(400, "Discount and delivery cannot be negative");
  }
  if (cleanDiscount > cleanSubtotal) {
    throw httpError(400, "Discount cannot exceed sale subtotal");
  }
  const rate = normalizeTaxRate(taxRate);
  const taxableBase = money(cleanSubtotal - cleanDiscount);
  const taxAmount = money(taxableBase * rate);
  const total = money(taxableBase + cleanDelivery + taxAmount);
  return {
    subtotal: cleanSubtotal,
    discount: cleanDiscount,
    delivery: cleanDelivery,
    taxAmount,
    total,
  };
}

let inventoryAuditTablesReady = false;

async function ensureInventoryAuditTables() {
  if (inventoryAuditTablesReady) return;

  await pool.query(`
    CREATE TABLE IF NOT EXISTS stock_movements (
      id SERIAL PRIMARY KEY,
      part_id INTEGER NOT NULL REFERENCES inventory(id),
      location_id INTEGER REFERENCES locations(id),
      change_qty DECIMAL(15, 2) NOT NULL,
      reason TEXT NOT NULL,
      reference TEXT,
      performed_by TEXT,
      performed_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);

  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_stock_movements_part_id
    ON stock_movements (part_id)
  `);

  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_stock_movements_reference
    ON stock_movements (reference)
  `);

  await pool.query(`
    DO $$
    BEGIN
      IF EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'stock_movements_reason_check'
          AND conrelid = 'stock_movements'::regclass
      ) THEN
        ALTER TABLE stock_movements
        DROP CONSTRAINT stock_movements_reason_check;
      END IF;

      ALTER TABLE stock_movements
      ADD CONSTRAINT stock_movements_reason_check
      CHECK (
        reason IN (
          'Sale', 'Return', 'Cash Return', 'Credit Return', 'Transfer In',
          'Transfer Out', 'PO Receipt', 'Adjustment', 'Damage', 'Opening Stock',
          'Purchase', 'Write-Off'
        )
      );
    EXCEPTION
      WHEN duplicate_object THEN NULL;
    END $$;
  `);

  inventoryAuditTablesReady = true;
}

let creditReturnTablesReady = false;

async function ensureCreditReturnTables() {
  if (creditReturnTablesReady) return;

  await pool.query(`
    ALTER TABLE credit_invoice_items
    ADD COLUMN IF NOT EXISTS returned_quantity DECIMAL(15, 2) NOT NULL DEFAULT 0
  `);

  await pool.query(`
    ALTER TABLE credit_invoices
    ADD COLUMN IF NOT EXISTS department_id INTEGER REFERENCES departments(id),
    ADD COLUMN IF NOT EXISTS returned_amount DECIMAL(15, 2) NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS returned_cost_amount DECIMAL(15, 2) NOT NULL DEFAULT 0
  `);

  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_credit_invoices_department_id
    ON credit_invoices (department_id)
  `);

  await pool.query(`
    DO $$
    BEGIN
      IF EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'credit_invoices_status_check'
          AND conrelid = 'credit_invoices'::regclass
      ) THEN
        ALTER TABLE credit_invoices
        DROP CONSTRAINT credit_invoices_status_check;
      END IF;

      ALTER TABLE credit_invoices
      ADD CONSTRAINT credit_invoices_status_check
      CHECK (
        status IN (
          'current', 'partial', 'overdue', 'paid', 'written_off', 'returned'
        )
      );
    EXCEPTION
      WHEN duplicate_object THEN NULL;
    END $$;
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS credit_returns (
      id SERIAL PRIMARY KEY,
      return_no TEXT NOT NULL UNIQUE,
      invoice_id INTEGER NOT NULL REFERENCES credit_invoices(id),
      customer_id INTEGER REFERENCES customers(id),
      return_date DATE NOT NULL DEFAULT CURRENT_DATE,
      total_amount DECIMAL(15, 2) NOT NULL DEFAULT 0,
      revenue_amount DECIMAL(15, 2) NOT NULL DEFAULT 0,
      tax_amount DECIMAL(15, 2) NOT NULL DEFAULT 0,
      cost_amount DECIMAL(15, 2) NOT NULL DEFAULT 0,
      ar_reduction DECIMAL(15, 2) NOT NULL DEFAULT 0,
      refund_liability DECIMAL(15, 2) NOT NULL DEFAULT 0,
      notes TEXT,
      created_by TEXT,
      created_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS credit_return_items (
      id SERIAL PRIMARY KEY,
      return_id INTEGER NOT NULL REFERENCES credit_returns(id) ON DELETE CASCADE,
      invoice_item_id INTEGER NOT NULL REFERENCES credit_invoice_items(id),
      part_id INTEGER REFERENCES inventory(id),
      part_name TEXT NOT NULL,
      quantity DECIMAL(15, 2) NOT NULL,
      unit_price DECIMAL(15, 2) NOT NULL,
      cost_price DECIMAL(15, 2) NOT NULL DEFAULT 0,
      subtotal DECIMAL(15, 2) NOT NULL,
      revenue_amount DECIMAL(15, 2) NOT NULL DEFAULT 0,
      tax_amount DECIMAL(15, 2) NOT NULL DEFAULT 0,
      cost_amount DECIMAL(15, 2) NOT NULL DEFAULT 0
    )
  `);

  await pool.query(`
    UPDATE credit_invoice_items
    SET returned_quantity = 0
    WHERE returned_quantity IS NULL
  `);

  await pool.query(`
    UPDATE credit_invoices
    SET returned_amount = COALESCE(returned_amount, 0),
        returned_cost_amount = COALESCE(returned_cost_amount, 0)
    WHERE returned_amount IS NULL
       OR returned_cost_amount IS NULL
  `);

  await pool.query(`
    UPDATE credit_invoices ci
    SET department_id = c.department_id
    FROM customers c
    WHERE ci.customer_id = c.id
      AND ci.department_id IS NULL
      AND c.department_id IS NOT NULL
  `);

  await pool.query(`
    UPDATE credit_invoices ci
    SET department_id = fallback.id
    FROM (
      SELECT d.id
      FROM departments d
      WHERE d.is_active = true
      ORDER BY
        CASE
          WHEN d.type = 'selling' THEN 0
          WHEN d.type = 'store' THEN 1
          WHEN d.type = 'management' THEN 2
          ELSE 3
        END,
        d.name ASC
      LIMIT 1
    ) fallback
    WHERE ci.department_id IS NULL
      AND fallback.id IS NOT NULL
  `);

  creditReturnTablesReady = true;
}

async function getDepartmentLocationId(db, departmentId) {
  if (!departmentId) return null;
  const department = await getDepartmentContext(db, departmentId);
  return department?.location_id || null;
}

async function generateCashSerial(db) {
  const dateStr = new Date().toISOString().split("T")[0].replace(/-/g, "");
  await db.query("LOCK TABLE cash_sales IN SHARE ROW EXCLUSIVE MODE");
  const countRes = await db.query(
    "SELECT COUNT(*) FROM cash_sales WHERE sale_date::date = CURRENT_DATE",
  );
  return `CSH-${dateStr}-${String(parseInt(countRes.rows[0].count, 10) + 1).padStart(4, "0")}`;
}

async function generateCashReturnSerial(db) {
  const now = new Date();
  const yyyymm = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}`;
  await db.query("LOCK TABLE cash_returns IN SHARE ROW EXCLUSIVE MODE");
  const countRes = await db.query(
    "SELECT COUNT(*) AS cnt FROM cash_returns WHERE return_no LIKE $1",
    [`CSR-${yyyymm}-%`],
  );
  return `CSR-${yyyymm}-${String(parseInt(countRes.rows[0].cnt, 10) + 1).padStart(4, "0")}`;
}

async function prepareDraftSaleItems(
  db,
  items,
  { locationId = null, departmentType = "selling" } = {},
) {
  await ensureInventoryPricingSchema(db);
  if (!Array.isArray(items) || items.length === 0) {
    throw httpError(400, "At least one sale item is required");
  }

  const lines = [];
  let subtotal = 0;
  let totalCost = 0;

  for (const raw of items) {
    const partId = Number(raw.part_id);
    if (!Number.isInteger(partId) || partId <= 0) {
      throw httpError(400, "Each sale item must reference an inventory part");
    }
    const quantity = positiveQuantity(raw.quantity);
    const invRes = await db.query(
      `SELECT id, part_name, quantity, cost_price, cost_two_price, selling_price
       FROM inventory
       WHERE id = $1`,
      [partId],
    );
    if (!invRes.rows.length) throw httpError(404, `Part ${partId} not found`);

    const part = invRes.rows[0];
    if (locationId) {
      const stockRes = await db.query(
        `SELECT quantity
         FROM stock_levels
         WHERE part_id = $1 AND location_id = $2`,
        [partId, locationId],
      );
      const locationQty = Number(stockRes.rows[0]?.quantity || 0);
      if (locationQty < quantity) {
        throw httpError(
          409,
          `Insufficient department stock for ${part.part_name}. Available: ${locationQty}`,
        );
      }
    }
    const pricing = salePricingForDepartment(part, departmentType);
    const submittedPrice =
      raw.unit_price !== undefined
        ? raw.unit_price
        : raw.selling_price !== undefined
          ? raw.selling_price
          : pricing.defaultUnitPrice;
    const unitPrice = money(submittedPrice);
    const costPrice = pricing.costPrice;
    if (unitPrice <= 0) throw httpError(400, "Unit price must be positive");
    if (unitPrice < costPrice) {
      throw httpError(
        400,
        `Selling price for ${part.part_name} cannot be below cost`,
      );
    }

    const lineSubtotal = money(quantity * unitPrice);
    const lineCost = money(quantity * costPrice);
    subtotal = money(subtotal + lineSubtotal);
    totalCost = money(totalCost + lineCost);
    lines.push({
      part_id: partId,
      part_name: part.part_name,
      quantity,
      unit_price: unitPrice,
      cost_price: costPrice,
      subtotal: lineSubtotal,
      cost_subtotal: lineCost,
    });
  }

  return { lines, subtotal, totalCost };
}

async function generateCreditSerial(db) {
  const now = new Date();
  const yyyymm = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}`;
  await db.query("LOCK TABLE credit_invoices IN SHARE ROW EXCLUSIVE MODE");
  const countRes = await db.query(
    "SELECT COUNT(*) AS cnt FROM credit_invoices WHERE serial_no LIKE $1",
    [`CRD-${yyyymm}-%`],
  );
  return `CRD-${yyyymm}-${String(parseInt(countRes.rows[0].cnt, 10) + 1).padStart(4, "0")}`;
}

async function generateReceiptSerial(db) {
  const now = new Date();
  const yyyymm = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}`;
  await db.query("LOCK TABLE credit_payments IN SHARE ROW EXCLUSIVE MODE");
  const countRes = await db.query(
    "SELECT COUNT(*) AS cnt FROM credit_payments WHERE reference LIKE $1",
    [`RCP-${yyyymm}-%`],
  );
  return `RCP-${yyyymm}-${String(parseInt(countRes.rows[0].cnt, 10) + 1).padStart(4, "0")}`;
}

async function generateCreditReturnSerial(db) {
  const now = new Date();
  const yyyymm = `${now.getFullYear()}${String(now.getMonth() + 1).padStart(2, "0")}`;
  await db.query("LOCK TABLE credit_returns IN SHARE ROW EXCLUSIVE MODE");
  const countRes = await db.query(
    "SELECT COUNT(*) AS cnt FROM credit_returns WHERE return_no LIKE $1",
    [`CRN-${yyyymm}-%`],
  );
  return `CRN-${yyyymm}-${String(parseInt(countRes.rows[0].cnt, 10) + 1).padStart(4, "0")}`;
}

async function prepareSaleItems(
  db,
  items,
  {
    locationId = null,
    reference,
    performedBy = "system",
    departmentType = "selling",
  } = {},
) {
  await ensureInventoryPricingSchema(db);
  if (!Array.isArray(items) || items.length === 0) {
    throw httpError(400, "At least one sale item is required");
  }

  const lines = [];
  let subtotal = 0;
  let totalCost = 0;

  for (const raw of items) {
    const partId = Number(raw.part_id);
    if (!Number.isInteger(partId) || partId <= 0) {
      throw httpError(400, "Each sale item must reference an inventory part");
    }
    const quantity = positiveQuantity(raw.quantity);
    const invRes = await db.query(
      `SELECT id, part_name, quantity, cost_price, cost_two_price, selling_price
       FROM inventory
       WHERE id = $1
       FOR UPDATE`,
      [partId],
    );
    if (!invRes.rows.length) throw httpError(404, `Part ${partId} not found`);

    const part = invRes.rows[0];
    const available = Number(part.quantity || 0);
    if (available < quantity) {
      throw httpError(
        409,
        `Insufficient stock for ${part.part_name}. Available: ${available}`,
      );
    }

    const submittedPrice =
      raw.unit_price !== undefined ? raw.unit_price : raw.selling_price;
    const unitPrice =
      submittedPrice === undefined ||
      submittedPrice === null ||
      submittedPrice === ""
        ? salePricingForDepartment(part, departmentType).defaultUnitPrice
        : money(submittedPrice);
    const { costPrice } = salePricingForDepartment(part, departmentType);
    if (unitPrice <= 0) throw httpError(400, "Unit price must be positive");
    if (unitPrice < costPrice) {
      throw httpError(
        400,
        `Selling price for ${part.part_name} cannot be below cost`,
      );
    }

    if (locationId) {
      const stockRes = await db.query(
        `SELECT quantity
         FROM stock_levels
         WHERE part_id = $1 AND location_id = $2
         FOR UPDATE`,
        [partId, locationId],
      );
      const locationQty = Number(stockRes.rows[0]?.quantity || 0);
      if (locationQty < quantity) {
        throw httpError(
          409,
          `Insufficient department stock for ${part.part_name}. Available: ${locationQty}`,
        );
      }
    }

    await db.query(
      "UPDATE inventory SET quantity = quantity - $1 WHERE id = $2",
      [quantity, partId],
    );
    if (locationId) {
      await db.query(
        `UPDATE stock_levels
         SET quantity = quantity - $1,
             updated_at = NOW()
         WHERE part_id = $2 AND location_id = $3`,
        [quantity, partId, locationId],
      );
    }
    await db.query(
      `INSERT INTO stock_movements
         (part_id, location_id, change_qty, reason, reference, performed_by)
       VALUES ($1, $2, $3, 'Sale', $4, $5)`,
      [partId, locationId, -quantity, reference, performedBy],
    );

    const lineSubtotal = money(quantity * unitPrice);
    const lineCost = money(quantity * costPrice);
    subtotal = money(subtotal + lineSubtotal);
    totalCost = money(totalCost + lineCost);
    lines.push({
      part_id: partId,
      part_name: part.part_name,
      quantity,
      unit_price: unitPrice,
      cost_price: costPrice,
      subtotal: lineSubtotal,
      cost_subtotal: lineCost,
    });
  }

  return { lines, subtotal, totalCost };
}

let journalPostingSchemaReady = false;

async function ensureJournalPostingSchema() {
  if (journalPostingSchemaReady) return;
  await pool.query(`
    ALTER TABLE journal_entries
      ADD COLUMN IF NOT EXISTS department_id INTEGER REFERENCES departments(id)
  `);

  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_journal_entries_department_id
    ON journal_entries (department_id)
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS credit_payments (
      id SERIAL PRIMARY KEY,
      invoice_id INTEGER REFERENCES credit_invoices(id),
      amount DECIMAL(15, 2) NOT NULL,
      payment_date DATE NOT NULL DEFAULT CURRENT_DATE,
      payment_method TEXT,
      reference TEXT,
      notes TEXT,
      created_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);

  await pool.query(`
    DO $$
    BEGIN
      IF EXISTS (
        SELECT 1
        FROM pg_constraint
        WHERE conname = 'journal_entries_entry_type_check'
          AND conrelid = 'journal_entries'::regclass
      ) THEN
        ALTER TABLE journal_entries
        DROP CONSTRAINT journal_entries_entry_type_check;
      END IF;

      ALTER TABLE journal_entries
      ADD CONSTRAINT journal_entries_entry_type_check
      CHECK (
        entry_type IN (
          'sale', 'tax', 'cogs', 'receipt', 'writeoff', 'discount',
          'sales_return', 'tax_return', 'cogs_return', 'purchase',
          'manual', 'correction', 'internal_transfer'
        )
      );
    EXCEPTION
      WHEN duplicate_object THEN NULL;
    END $$;
  `);

  journalPostingSchemaReady = true;
}

let journalEntryTypesReady = false;

async function ensureJournalEntryTypes() {
  if (journalEntryTypesReady) return;

  await ensureCustomersTable();
  await ensureJournalPostingSchema();
  await ensureCashSalesDepartmentColumn();
  await ensureCreditReturnTables();
  await ensurePurchasesTables();
  await ensureDepartmentLocationTable(pool);
  await ensureInventoryPricingSchema(pool);

  await pool.query(`
    UPDATE journal_entries je
    SET department_id = source.department_id
    FROM (
      SELECT reference, MIN(department_id)::int AS department_id
      FROM (
        SELECT serial_no AS reference, department_id
        FROM cash_sales
        WHERE department_id IS NOT NULL

        UNION ALL

        SELECT cr.return_no AS reference, cs.department_id
        FROM cash_returns cr
        JOIN cash_sales cs ON cs.id = cr.sale_id
        WHERE cs.department_id IS NOT NULL

        UNION ALL

        SELECT serial_no AS reference, department_id
        FROM credit_invoices
        WHERE department_id IS NOT NULL

        UNION ALL

        SELECT CONCAT('WO-', serial_no) AS reference, department_id
        FROM credit_invoices
        WHERE department_id IS NOT NULL

        UNION ALL

        SELECT cp.reference AS reference, ci.department_id
        FROM credit_payments cp
        JOIN credit_invoices ci ON ci.id = cp.invoice_id
        WHERE cp.reference IS NOT NULL
          AND ci.department_id IS NOT NULL

        UNION ALL

        SELECT cr.return_no AS reference, ci.department_id
        FROM credit_returns cr
        JOIN credit_invoices ci ON ci.id = cr.invoice_id
        WHERE ci.department_id IS NOT NULL

        UNION ALL

        SELECT p.purchase_number AS reference, dl.department_id
        FROM purchases p
        JOIN department_locations dl ON dl.location_id = p.location_id
        WHERE p.purchase_number IS NOT NULL
          AND dl.department_id IS NOT NULL
      ) raw
      WHERE reference IS NOT NULL
      GROUP BY reference
    ) source
    WHERE je.department_id IS NULL
      AND je.reference = source.reference
      AND source.department_id IS NOT NULL
  `);

  await pool.query(`
    UPDATE journal_entries je
    SET department_id = fallback.id
    FROM (
      SELECT d.id
      FROM departments d
      WHERE d.is_active = true
      ORDER BY
        CASE WHEN d.type = 'management' THEN 0 ELSE 1 END,
        CASE WHEN LOWER(d.name) LIKE '%admin%' THEN 0 ELSE 1 END,
        d.name ASC
      LIMIT 1
    ) fallback
    WHERE je.department_id IS NULL
      AND fallback.id IS NOT NULL
  `);

  journalEntryTypesReady = true;
}

const ACCOUNT_TYPES = [
  "assets",
  "liabilities",
  "equity",
  "revenues",
  "expenses",
];

const DEFAULT_CHART_ACCOUNTS = [
  { name: "Cash on Hand", type: "assets" },
  { name: "Cash on Hand - USD", type: "assets" },
  { name: "Cash on Hand - SLSH", type: "assets" },
  { name: "Mobile Money - Zaad SLSH", type: "assets" },
  { name: "Mobile Money - Zaad USD", type: "assets" },
  { name: "Mobile Money - eDahab SLSH", type: "assets" },
  { name: "Mobile Money - eDahab USD", type: "assets" },
  { name: "Bank", type: "assets" },
  { name: "Cheques Receivable", type: "assets" },
  { name: "Accounts Receivable", type: "assets" },
  { name: "Interdepartment Receivable", type: "assets" },
  { name: "Inventory", type: "assets" },
  { name: "Fixed Assets", type: "assets" },
  { name: "Accounts Payable", type: "liabilities" },
  { name: "Interdepartment Payable", type: "liabilities" },
  { name: "Tax Payable", type: "liabilities" },
  { name: "Customer Refund Liability", type: "liabilities" },
  { name: "Owner's Equity", type: "equity" },
  { name: "Retained Earnings", type: "equity" },
  { name: "Sales Revenue", type: "revenues" },
  { name: "Sales Returns and Allowances", type: "revenues" },
  { name: "Cost of Goods Sold", type: "expenses" },
  { name: "Discounts Allowed", type: "expenses" },
  { name: "Operating Expenses", type: "expenses" },
];

let chartOfAccountsReady = false;

async function ensureChartOfAccountsTable(db = pool) {
  if (chartOfAccountsReady) return;
  await db.query(`
    CREATE TABLE IF NOT EXISTS chart_of_accounts (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      type TEXT NOT NULL,
      is_active BOOLEAN NOT NULL DEFAULT true,
      system_account BOOLEAN NOT NULL DEFAULT false,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);
  await db.query(`
    ALTER TABLE chart_of_accounts
      ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT true,
      ADD COLUMN IF NOT EXISTS system_account BOOLEAN NOT NULL DEFAULT false,
      ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW()
  `);
  await db.query(`
    DELETE FROM chart_of_accounts a
    USING chart_of_accounts b
    WHERE a.name = b.name
      AND a.id > b.id
  `);
  await db.query(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_chart_of_accounts_name_unique
    ON chart_of_accounts (name)
  `);
  for (const account of DEFAULT_CHART_ACCOUNTS) {
    await db.query(
      `INSERT INTO chart_of_accounts (name, type, system_account)
       VALUES ($1, $2, true)
       ON CONFLICT (name) DO UPDATE SET
         type = EXCLUDED.type,
         system_account = true,
         updated_at = NOW()`,
      [account.name, account.type],
    );
  }
  chartOfAccountsReady = true;
}

async function getChartAccount(db, accountId) {
  await ensureChartOfAccountsTable(db);
  const { rows } = await db.query(
    `SELECT id, name, type, is_active
     FROM chart_of_accounts
     WHERE id = $1`,
    [accountId],
  );
  if (!rows.length) throw httpError(400, "Journal account not found");
  if (rows[0].is_active === false) {
    throw httpError(409, `${rows[0].name} is inactive`);
  }
  return rows[0];
}

function requireJournalEntryRole(req) {
  if (
    !["admin", "manager", "accountant"].includes(req.user?.role) &&
    !canManageSystem(req.user)
  ) {
    throw httpError(403, "Only accounting users can post journal corrections");
  }
}

async function postJournalEntries(entries, db = pool) {
  await ensureJournalPostingSchema();

  for (const e of entries) {
    const amount = money(e.amount);
    if (amount <= 0) continue;
    await db.query(
      `INSERT INTO journal_entries
         (entry_date, reference, description, debit_account, credit_account,
          amount, entry_type, module, department_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [
        e.date,
        e.reference,
        e.description,
        e.debit,
        e.credit,
        amount,
        e.type,
        e.module || "credit",
        e.departmentId || null,
      ],
    );
  }
}

// ================================================================
// CREDIT SERIAL — READ-ONLY PREVIEW
// Format: CRD-YYYYMM-NNNN  (e.g. CRD-202605-0003)
//         RCP-YYYYMM-NNNN  for receipts
//
// THIS DOES NOT ADVANCE ANY SEQUENCE.
// It counts existing invoices this month so page-refresh never
// wastes numbers. The real serial is assigned inside POST /api/credit-sales.
// ================================================================
// ================================================================
// CUSTOMER ROUTES
// ================================================================

let customersTableReady = false;

async function ensureCustomersTable() {
  if (customersTableReady) return;

  await pool.query(`
    CREATE TABLE IF NOT EXISTS customers (
      id SERIAL PRIMARY KEY,
      name TEXT NOT NULL,
      phone TEXT,
      email TEXT,
      address TEXT,
      credit_limit DECIMAL(15, 2) DEFAULT 1000,
      current_balance DECIMAL(15, 2) DEFAULT 0,
      department_id INTEGER REFERENCES departments(id),
      is_active BOOLEAN NOT NULL DEFAULT true,
      created_at TIMESTAMPTZ DEFAULT NOW(),
      updated_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);

  await pool.query(`
    ALTER TABLE customers
      ADD COLUMN IF NOT EXISTS department_id INTEGER REFERENCES departments(id),
      ADD COLUMN IF NOT EXISTS is_active BOOLEAN NOT NULL DEFAULT true,
      ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW()
  `);

  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_customers_department_id
    ON customers (department_id)
  `);

  await pool.query(`
    UPDATE customers c
    SET department_id = src.department_id
    FROM (
      SELECT customer_id, MIN(department_id) AS department_id
      FROM credit_invoices
      WHERE department_id IS NOT NULL
      GROUP BY customer_id
    ) src
    WHERE c.id = src.customer_id
      AND c.department_id IS NULL
  `);

  await pool.query(`
    UPDATE customers c
    SET department_id = fallback.id
    FROM (
      SELECT d.id
      FROM departments d
      WHERE d.is_active = true
      ORDER BY
        CASE
          WHEN d.type = 'selling' THEN 0
          WHEN d.type = 'store' THEN 1
          WHEN d.type = 'management' THEN 2
          ELSE 3
        END,
        d.name ASC
      LIMIT 1
    ) fallback
    WHERE c.department_id IS NULL
      AND fallback.id IS NOT NULL
  `);

  await pool.query(`
    UPDATE customers
    SET updated_at = COALESCE(updated_at, created_at, NOW())
    WHERE updated_at IS NULL
  `);

  customersTableReady = true;
}

app.get("/api/customers", requireAuth, async (req, res) => {
  try {
    await ensureCustomersTable();
    const includeInactive = req.query.include_inactive === "true";
    const values = [includeInactive];
    const conditions = [`($1::boolean = true OR c.is_active = true)`];
    if (!req.isManagement) {
      if (!req.user.department_id) return res.json([]);
      values.push(req.user.department_id);
      conditions.push(`c.department_id = $${values.length}`);
    } else if (req.query.department_id && req.query.department_id !== "all") {
      values.push(req.query.department_id);
      conditions.push(`c.department_id = $${values.length}`);
    }
    const result = await pool.query(
      `SELECT c.*, d.name AS department_name, d.type AS department_type
       FROM customers c
       LEFT JOIN departments d ON d.id = c.department_id
       WHERE ${conditions.join(" AND ")}
       ORDER BY c.name ASC`,
      values,
    );
    res.json(result.rows);
  } catch (err) {
    const status = err.status || 500;
    res.status(status).json({ error: err.message });
  }
});

app.post("/api/customers", requireAuth, async (req, res) => {
  const { name, phone, email, address, credit_limit, department_id } = req.body;
  if (!name?.trim()) return res.status(400).json({ error: "name is required" });
  try {
    await ensureCustomersTable();
    let customerDepartmentId = req.user.department_id;
    if (req.isManagement) {
      customerDepartmentId = department_id || null;
      if (!customerDepartmentId) {
        const salesDepartment = await getAdminActionDepartment(pool, {
          requireLocation: true,
          allowedTypes: SALES_DEPARTMENT_TYPES,
        });
        customerDepartmentId =
          salesDepartment?.id || req.user.department_id || null;
      }
    }
    if (!req.isManagement && !customerDepartmentId) {
      throw httpError(403, "User must be assigned to a department");
    }
    const result = await pool.query(
      `INSERT INTO customers (name, phone, email, address, credit_limit, department_id)
       VALUES ($1,$2,$3,$4,$5,$6) RETURNING *`,
      [
        name.trim(),
        phone || null,
        email || null,
        address || null,
        Number(credit_limit) || 1000,
        customerDepartmentId,
      ],
    );
    res.status(201).json(result.rows[0]);
  } catch (err) {
    const status = err.status || 500;
    res.status(status).json({ error: err.message });
  }
});

app.put("/api/customers/:id", requireAuth, async (req, res) => {
  const { id } = req.params;
  const {
    name,
    phone,
    email,
    address,
    credit_limit,
    is_active,
    department_id,
  } = req.body;

  try {
    await ensureCustomersTable();
    const current = await pool.query("SELECT * FROM customers WHERE id = $1", [
      id,
    ]);
    if (!current.rows.length) {
      return res.status(404).json({ error: "Customer not found" });
    }

    const existing = current.rows[0];
    if (
      !req.isManagement &&
      Number(existing.department_id) !== Number(req.user.department_id)
    ) {
      return res
        .status(403)
        .json({ error: "Customer belongs to another department" });
    }
    const nextName = name === undefined ? existing.name : String(name).trim();
    if (!nextName) {
      return res.status(400).json({ error: "name is required" });
    }
    const nextCreditLimit =
      credit_limit === undefined
        ? existing.credit_limit
        : Number(credit_limit) || 0;

    const result = await pool.query(
      `UPDATE customers
       SET name = $1,
           phone = $2,
           email = $3,
           address = $4,
           credit_limit = $5,
           is_active = $6,
           department_id = $7,
           updated_at = NOW()
       WHERE id = $8
       RETURNING *`,
      [
        nextName,
        phone === undefined ? existing.phone : phone || null,
        email === undefined ? existing.email : email || null,
        address === undefined ? existing.address : address || null,
        nextCreditLimit,
        typeof is_active === "boolean" ? is_active : existing.is_active,
        req.isManagement && department_id !== undefined
          ? department_id || null
          : existing.department_id,
        id,
      ],
    );
    res.json(result.rows[0]);
  } catch (err) {
    const status = err.status || 500;
    res.status(status).json({ error: err.message });
  }
});

// ================================================================
// JOURNAL ENTRIES
// ================================================================
function cashLedgerSection(entry, direction) {
  const entryType = String(entry.entry_type || "").toLowerCase();
  const module = String(entry.module || "").toLowerCase();
  const debit = String(entry.debit_account || "").toLowerCase();
  const credit = String(entry.credit_account || "").toLowerCase();

  if (direction === "inflow") {
    if (module === "cash" && ["sale", "tax"].includes(entryType)) {
      return "cash_sales";
    }
    if (entryType === "receipt" || credit.includes("accounts receivable")) {
      return "credit_receipts";
    }
    return "other_inflows";
  }

  if (module === "cash" && ["sales_return", "tax_return"].includes(entryType)) {
    return "cash_returns";
  }
  if (entryType === "purchase") return "purchases";
  if (
    debit.includes("expense") ||
    debit.includes("salary") ||
    debit.includes("rent")
  ) {
    return "expenses";
  }
  return "expenses";
}

function cashLedgerSectionLabel(section) {
  return (
    {
      cash_sales: "Cash Sales",
      credit_receipts: "Credit Receipts",
      cash_returns: "Cash Returns",
      purchases: "Purchases Paid",
      expenses: "Expenses / Outflows",
      other_inflows: "Other Inflows",
    }[section] || "Other Cash Movement"
  );
}

function sortCashLedgerSection(section) {
  return (
    {
      cash_sales: 1,
      credit_receipts: 2,
      other_inflows: 3,
      cash_returns: 4,
      purchases: 5,
      expenses: 6,
    }[section] || 9
  );
}

app.get("/api/cash-ledger", requireAuth, async (req, res) => {
  const { from, to, department_id, limit = 5000 } = req.query;

  try {
    await ensureJournalEntryTypes();
    await ensurePaymentMethodsTable(pool);

    const paymentAccounts = await pool.query(`
      SELECT DISTINCT account_name
      FROM payment_methods
      WHERE account_name IS NOT NULL
        AND (
          kind IN ('cash', 'mobile_money', 'bank')
          OR account_name ILIKE '%cash%'
          OR account_name ILIKE '%bank%'
          OR account_name ILIKE '%mobile%'
        )
    `);
    const journalCashAccounts = await pool.query(`
      SELECT DISTINCT account_name
      FROM (
        SELECT debit_account AS account_name FROM journal_entries
        UNION
        SELECT credit_account AS account_name FROM journal_entries
      ) accounts
      WHERE account_name IS NOT NULL
        AND (
          account_name ILIKE '%cash%'
          OR account_name ILIKE '%bank%'
          OR account_name ILIKE '%mobile%'
          OR account_name ILIKE '%zaad%'
          OR account_name ILIKE '%edahab%'
        )
    `);
    const cashAccounts = Array.from(
      new Set([
        "Cash on Hand",
        "Bank",
        ...paymentAccounts.rows.map((row) => row.account_name).filter(Boolean),
        ...journalCashAccounts.rows
          .map((row) => row.account_name)
          .filter(Boolean),
      ]),
    );

    const values = [cashAccounts];
    const conditions = [
      "(debit_account = ANY($1::text[]) OR credit_account = ANY($1::text[]))",
    ];

    if (from) {
      values.push(from);
      conditions.push(`entry_date >= $${values.length}`);
    }
    if (to) {
      values.push(to);
      conditions.push(`entry_date <= $${values.length}`);
    }
    if (!req.isManagement) {
      if (!req.user.department_id) {
        return res.json({
          cash_accounts: cashAccounts,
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
        });
      }
      values.push(req.user.department_id);
      conditions.push(`department_id = $${values.length}`);
    } else if (department_id && department_id !== "all") {
      values.push(department_id);
      conditions.push(`department_id = $${values.length}`);
    }

    values.push(Math.min(Number(limit) || 5000, 20000));
    const rows = (
      await pool.query(
        `SELECT je.id, je.entry_date::text AS entry_date, je.reference, je.description,
                je.debit_account, je.credit_account, je.amount, je.entry_type,
                je.module, je.created_at, je.department_id,
                d.name AS department_name, d.type AS department_type
         FROM journal_entries je
         LEFT JOIN departments d ON d.id = je.department_id
         WHERE ${conditions.join(" AND ")}
         ORDER BY je.entry_date DESC, je.id DESC
         LIMIT $${values.length}`,
        values,
      )
    ).rows;

    const transactionMap = new Map();

    for (const row of rows) {
      const debitCash = cashAccounts.includes(row.debit_account);
      const creditCash = cashAccounts.includes(row.credit_account);
      if (debitCash && creditCash) continue;
      if (!debitCash && !creditCash) continue;

      const direction = debitCash ? "inflow" : "outflow";
      const section = cashLedgerSection(row, direction);
      const date = String(row.entry_date).slice(0, 10);
      const cashAccount = debitCash ? row.debit_account : row.credit_account;
      const key = [
        date,
        row.reference || `JE-${row.id}`,
        section,
        direction,
        cashAccount,
      ].join("|");

      if (!transactionMap.has(key)) {
        transactionMap.set(key, {
          date,
          reference: row.reference || `JE-${row.id}`,
          description: row.description || cashLedgerSectionLabel(section),
          section,
          section_label: cashLedgerSectionLabel(section),
          direction,
          cash_account: cashAccount,
          module: row.module,
          entry_type: row.entry_type,
          department_id: row.department_id,
          department_name: row.department_name,
          department_type: row.department_type,
          amount: 0,
          journal_ids: [],
        });
      }

      const transaction = transactionMap.get(key);
      transaction.amount += Number(row.amount || 0);
      transaction.journal_ids.push(row.id);
    }

    const transactions = Array.from(transactionMap.values())
      .map((transaction) => ({
        ...transaction,
        amount: money(transaction.amount),
      }))
      .sort(
        (a, b) =>
          b.date.localeCompare(a.date) ||
          sortCashLedgerSection(a.section) - sortCashLedgerSection(b.section) ||
          a.reference.localeCompare(b.reference),
      );

    const dayMap = new Map();
    const summary = {
      total_inflow: 0,
      total_outflow: 0,
      net_flow: 0,
      cash_sales: 0,
      credit_receipts: 0,
      expenses: 0,
      purchases: 0,
      cash_returns: 0,
      transaction_count: transactions.length,
    };

    for (const transaction of transactions) {
      if (!dayMap.has(transaction.date)) {
        dayMap.set(transaction.date, {
          date: transaction.date,
          total_inflow: 0,
          total_outflow: 0,
          net_flow: 0,
          sections: {},
          transactions: [],
        });
      }

      const day = dayMap.get(transaction.date);
      const signed =
        transaction.direction === "inflow"
          ? transaction.amount
          : -transaction.amount;
      day.transactions.push(transaction);
      if (!day.sections[transaction.section]) {
        day.sections[transaction.section] = {
          key: transaction.section,
          label: transaction.section_label,
          direction: transaction.direction,
          total: 0,
          count: 0,
        };
      }
      day.sections[transaction.section].total = money(
        day.sections[transaction.section].total + transaction.amount,
      );
      day.sections[transaction.section].count += 1;
      day.total_inflow = money(
        day.total_inflow +
          (transaction.direction === "inflow" ? transaction.amount : 0),
      );
      day.total_outflow = money(
        day.total_outflow +
          (transaction.direction === "outflow" ? transaction.amount : 0),
      );
      day.net_flow = money(day.net_flow + signed);

      summary.total_inflow = money(
        summary.total_inflow +
          (transaction.direction === "inflow" ? transaction.amount : 0),
      );
      summary.total_outflow = money(
        summary.total_outflow +
          (transaction.direction === "outflow" ? transaction.amount : 0),
      );
      summary.net_flow = money(summary.net_flow + signed);
      if (transaction.section in summary) {
        summary[transaction.section] = money(
          summary[transaction.section] + transaction.amount,
        );
      }
    }

    const days = Array.from(dayMap.values()).map((day) => ({
      ...day,
      sections: Object.values(day.sections).sort(
        (a, b) => sortCashLedgerSection(a.key) - sortCashLedgerSection(b.key),
      ),
    }));

    res.json({
      cash_accounts: cashAccounts,
      summary,
      days,
      transactions,
    });
  } catch (err) {
    console.error("cash-ledger GET:", err);
    res
      .status(500)
      .json({ error: err.message || "Failed to fetch cash ledger" });
  }
});

app.get("/api/chart-of-accounts", requireAuth, async (req, res) => {
  try {
    await ensureChartOfAccountsTable();
    const includeInactive = req.query.include_inactive === "true";
    const { rows } = await pool.query(
      `SELECT id, name, type, is_active, system_account, created_at, updated_at
       FROM chart_of_accounts
       WHERE ($1::boolean = true OR is_active = true)
       ORDER BY
         CASE type
           WHEN 'assets' THEN 1
           WHEN 'liabilities' THEN 2
           WHEN 'equity' THEN 3
           WHEN 'revenues' THEN 4
           WHEN 'expenses' THEN 5
           ELSE 9
         END,
         name ASC`,
      [includeInactive],
    );
    res.json(rows);
  } catch (err) {
    console.error("chart-of-accounts GET:", err);
    res.status(500).json({ error: err.message || "Failed to fetch accounts" });
  }
});

app.post(
  "/api/chart-of-accounts",
  requireAuth,
  requireAdmin,
  async (req, res) => {
    const { name, type, is_active } = req.body;
    const accountName = String(name || "").trim();
    const accountType = String(type || "")
      .trim()
      .toLowerCase();
    if (!accountName)
      return res.status(400).json({ error: "Account name is required" });
    if (!ACCOUNT_TYPES.includes(accountType)) {
      return res.status(400).json({
        error:
          "Account type must be assets, liabilities, equity, revenues, or expenses",
      });
    }
    try {
      await ensureChartOfAccountsTable();
      const { rows } = await pool.query(
        `INSERT INTO chart_of_accounts (name, type, is_active, system_account)
       VALUES ($1, $2, $3, false)
       RETURNING *`,
        [accountName, accountType, is_active !== false],
      );
      res.status(201).json(rows[0]);
    } catch (err) {
      if (err.code === "23505") {
        return res.status(409).json({ error: "Account already exists" });
      }
      console.error("chart-of-accounts POST:", err);
      res
        .status(500)
        .json({ error: err.message || "Failed to create account" });
    }
  },
);

app.put(
  "/api/chart-of-accounts/:id",
  requireAuth,
  requireAdmin,
  async (req, res) => {
    const { id } = req.params;
    const { name, type, is_active } = req.body;
    const sets = [];
    const values = [];
    if (name !== undefined) {
      const accountName = String(name || "").trim();
      if (!accountName)
        return res.status(400).json({ error: "Account name is required" });
      values.push(accountName);
      sets.push(`name = $${values.length}`);
    }
    if (type !== undefined) {
      const accountType = String(type || "")
        .trim()
        .toLowerCase();
      if (!ACCOUNT_TYPES.includes(accountType)) {
        return res.status(400).json({
          error:
            "Account type must be assets, liabilities, equity, revenues, or expenses",
        });
      }
      values.push(accountType);
      sets.push(`type = $${values.length}`);
    }
    if (is_active !== undefined) {
      values.push(Boolean(is_active));
      sets.push(`is_active = $${values.length}`);
    }
    if (!sets.length)
      return res.status(400).json({ error: "Nothing to update" });
    try {
      await ensureChartOfAccountsTable();
      sets.push("updated_at = NOW()");
      values.push(id);
      const { rows } = await pool.query(
        `UPDATE chart_of_accounts
       SET ${sets.join(", ")}
       WHERE id = $${values.length}
       RETURNING *`,
        values,
      );
      if (!rows.length)
        return res.status(404).json({ error: "Account not found" });
      res.json(rows[0]);
    } catch (err) {
      if (err.code === "23505") {
        return res.status(409).json({ error: "Account already exists" });
      }
      console.error("chart-of-accounts PUT:", err);
      res
        .status(500)
        .json({ error: err.message || "Failed to update account" });
    }
  },
);

app.delete(
  "/api/chart-of-accounts/:id",
  requireAuth,
  requireAdmin,
  async (req, res) => {
    const { id } = req.params;
    try {
      await ensureChartOfAccountsTable();
      const accountRes = await pool.query(
        "SELECT * FROM chart_of_accounts WHERE id = $1",
        [id],
      );
      if (!accountRes.rows.length) {
        return res.status(404).json({ error: "Account not found" });
      }
      const account = accountRes.rows[0];
      const usage = await pool.query(
        `SELECT
         EXISTS (SELECT 1 FROM journal_lines WHERE account_id = $1) AS used_lines,
         EXISTS (
           SELECT 1 FROM journal_entries
           WHERE debit_account = $2 OR credit_account = $2
         ) AS used_entries`,
        [id, account.name],
      );
      if (
        usage.rows[0].used_lines ||
        usage.rows[0].used_entries ||
        account.system_account
      ) {
        await pool.query(
          "UPDATE chart_of_accounts SET is_active = false, updated_at = NOW() WHERE id = $1",
          [id],
        );
        return res.json({
          message: "Account is used by the system, so it was deactivated",
        });
      }
      await pool.query("DELETE FROM chart_of_accounts WHERE id = $1", [id]);
      res.json({ message: "Account deleted" });
    } catch (err) {
      console.error("chart-of-accounts DELETE:", err);
      res
        .status(500)
        .json({ error: err.message || "Failed to delete account" });
    }
  },
);

// ================================================================
// IFRS-STYLE ACCOUNTING STATEMENTS (ledger-based reports)
// ================================================================
function accountStatementCategory(accountName, accountType) {
  const name = String(accountName || "").toLowerCase();
  const type = String(accountType || "").toLowerCase();
  if (type === "assets") {
    if (
      name.includes("fixed") ||
      name.includes("ppe") ||
      name.includes("asset")
    )
      return "non_current_assets";
    return "current_assets";
  }
  if (type === "liabilities") return "current_liabilities";
  if (type === "equity") return "equity";
  if (type === "revenues") {
    if (
      name.includes("return") ||
      name.includes("allowance") ||
      name.includes("discount")
    )
      return "contra_revenue";
    return "revenue";
  }
  if (type === "expenses") {
    if (name.includes("cost of goods") || name === "cogs") return "cogs";
    return "operating_expenses";
  }
  return "other";
}

function statementLine(label, amount, details = [], source = "ledger") {
  return {
    label,
    amount: money(amount),
    source,
    details: details.map((d) => ({
      id: d.id,
      date: String(d.entry_date || "").slice(0, 10),
      reference: d.reference,
      description: d.description,
      debit_account: d.debit_account,
      credit_account: d.credit_account,
      amount: money(d.amount),
      entry_type: d.entry_type,
      module: d.module,
      department_id: d.department_id,
      department_name: d.department_name,
    })),
  };
}

function sumLines(lines) {
  return money(
    (lines || []).reduce((sum, line) => sum + Number(line.amount || 0), 0),
  );
}

function isCashLikeAccount(name) {
  const n = String(name || "").toLowerCase();
  return (
    n.includes("cash") ||
    n.includes("bank") ||
    n.includes("mobile") ||
    n.includes("zaad") ||
    n.includes("edahab") ||
    n.includes("cheque")
  );
}

app.get("/api/accounting/statements", requireAuth, async (req, res) => {
  const { from, to, department_id } = req.query;
  const statementFrom = from || `${new Date().getFullYear()}-01-01`;
  const statementTo = to || todaySql();

  try {
    await ensureJournalEntryTypes();
    await ensureChartOfAccountsTable(pool);
    await ensurePaymentMethodsTable(pool);
    await ensureInventoryPricingSchema(pool);

    const conditionsForPeriod = ["je.entry_date >= $1", "je.entry_date <= $2"];
    const valuesForPeriod = [statementFrom, statementTo];
    const conditionsToDate = ["je.entry_date <= $1"];
    const valuesToDate = [statementTo];

    if (!req.isManagement) {
      if (!req.user.department_id) {
        return res.json({
          from: statementFrom,
          to: statementTo,
          profit_loss: {},
          balance_sheet: {},
          cash_flow: {},
          controls: { warning: "User is not assigned to a department" },
        });
      }
      valuesForPeriod.push(req.user.department_id);
      valuesToDate.push(req.user.department_id);
      conditionsForPeriod.push(`je.department_id = $${valuesForPeriod.length}`);
      conditionsToDate.push(`je.department_id = $${valuesToDate.length}`);
    } else if (department_id && department_id !== "all") {
      valuesForPeriod.push(department_id);
      valuesToDate.push(department_id);
      conditionsForPeriod.push(`je.department_id = $${valuesForPeriod.length}`);
      conditionsToDate.push(`je.department_id = $${valuesToDate.length}`);
    }

    const ledgerSql = (whereClause) => `
      SELECT je.id, je.entry_date, je.reference, je.description, je.debit_account,
             je.credit_account, je.amount, je.entry_type, je.module, je.department_id,
             d.name AS department_name,
             coa.name AS account_name,
             coa.type AS account_type,
             side.side,
             CASE
               WHEN side.side = 'debit' AND coa.type IN ('assets','expenses') THEN je.amount
               WHEN side.side = 'debit' THEN -je.amount
               WHEN side.side = 'credit' AND coa.type IN ('liabilities','equity','revenues') THEN je.amount
               ELSE -je.amount
             END AS signed_balance,
             CASE
               WHEN side.side = 'debit' THEN je.amount ELSE -je.amount
             END AS debit_positive_amount,
             CASE
               WHEN side.side = 'credit' THEN je.amount ELSE -je.amount
             END AS credit_positive_amount
      FROM journal_entries je
      CROSS JOIN LATERAL (
        VALUES (je.debit_account, 'debit'), (je.credit_account, 'credit')
      ) AS side(account_name, side)
      JOIN chart_of_accounts coa ON lower(coa.name) = lower(side.account_name)
      LEFT JOIN departments d ON d.id = je.department_id
      WHERE ${whereClause}
    `;

    const periodRows = (
      await pool.query(
        ledgerSql(conditionsForPeriod.join(" AND ")),
        valuesForPeriod,
      )
    ).rows;
    const toDateRows = (
      await pool.query(ledgerSql(conditionsToDate.join(" AND ")), valuesToDate)
    ).rows;

    const groupRows = (rows, useBalance = true) => {
      const map = new Map();
      for (const row of rows) {
        const key = row.account_name;
        if (!map.has(key)) {
          map.set(key, {
            name: row.account_name,
            type: row.account_type,
            amount: 0,
            details: [],
          });
        }
        const item = map.get(key);
        item.amount += Number(
          useBalance ? row.signed_balance : row.credit_positive_amount,
        );
        item.details.push(row);
      }
      return Array.from(map.values()).map((x) => ({
        ...x,
        amount: money(x.amount),
      }));
    };

    const periodAccounts = groupRows(periodRows, true);
    const balanceAccounts = groupRows(toDateRows, true);

    const lineByCategory = (accounts, category) =>
      accounts
        .filter(
          (a) =>
            accountStatementCategory(a.name, a.type) === category &&
            Math.abs(Number(a.amount || 0)) > 0.004,
        )
        .map((a) =>
          statementLine(a.name, Math.abs(a.amount), a.details, "ledger"),
        );

    const revenue = lineByCategory(periodAccounts, "revenue");
    const contraRevenue = lineByCategory(periodAccounts, "contra_revenue");
    const cogs = lineByCategory(periodAccounts, "cogs");
    const operatingExpenses = lineByCategory(
      periodAccounts,
      "operating_expenses",
    );
    const grossRevenue = sumLines(revenue);
    const returnsAllowances = sumLines(contraRevenue);
    const netRevenue = money(grossRevenue - returnsAllowances);
    const costOfSales = sumLines(cogs);
    const grossProfit = money(netRevenue - costOfSales);
    const totalOperatingExpenses = sumLines(operatingExpenses);
    const netProfit = money(grossProfit - totalOperatingExpenses);

    let currentAssets = lineByCategory(balanceAccounts, "current_assets");
    let nonCurrentAssets = lineByCategory(
      balanceAccounts,
      "non_current_assets",
    );
    const currentLiabilities = lineByCategory(
      balanceAccounts,
      "current_liabilities",
    );
    const equityBase = lineByCategory(balanceAccounts, "equity");

    const inventoryValue = await pool.query(
      `SELECT COALESCE(SUM(quantity * cost_price), 0) AS value, COUNT(*)::int AS items FROM inventory`,
    );
    const invValue = money(inventoryValue.rows[0]?.value || 0);
    if (invValue > 0) {
      currentAssets = currentAssets.filter(
        (line) => line.label !== "Inventory",
      );
      currentAssets.push(
        statementLine("Inventory", invValue, [], "inventory subledger / IAS 2"),
      );
    }

    const assetsSummary = await pool.query(
      `SELECT COUNT(*)::int AS count, COALESCE(SUM(current_value), 0) AS value FROM assets`,
    );
    const fixedAssetValue = money(assetsSummary.rows[0]?.value || 0);
    if (fixedAssetValue > 0) {
      nonCurrentAssets = nonCurrentAssets.filter(
        (line) => line.label !== "Fixed Assets",
      );
      nonCurrentAssets.push(
        statementLine(
          "Property, plant and equipment",
          fixedAssetValue,
          [],
          "fixed assets subledger / IAS 16",
        ),
      );
    }

    const totalCurrentAssets = sumLines(currentAssets);
    const totalNonCurrentAssets = sumLines(nonCurrentAssets);
    const totalAssets = money(totalCurrentAssets + totalNonCurrentAssets);
    const totalLiabilities = sumLines(currentLiabilities);
    const equity = [
      ...equityBase,
      statementLine(
        "Current period profit / loss",
        netProfit,
        [],
        "profit and loss close",
      ),
    ];
    const totalEquity = sumLines(equity);

    const cashAccountNames = Array.from(
      new Set([
        "Cash on Hand",
        "Cash on Hand - USD",
        "Cash on Hand - SLSH",
        "Bank",
        "Cheques Receivable",
        ...periodRows.map((r) => r.account_name).filter(isCashLikeAccount),
      ]),
    );
    const cashMovements = periodRows.filter((r) =>
      cashAccountNames.includes(r.account_name),
    );
    const cashLines = [];
    for (const row of cashMovements) {
      const isInflow = Number(row.signed_balance) > 0;
      const otherAccount =
        row.side === "debit" ? row.credit_account : row.debit_account;
      const category = /fixed|asset|ppe/i.test(otherAccount)
        ? "investing"
        : /equity|owner|loan|capital/i.test(otherAccount)
          ? "financing"
          : "operating";
      cashLines.push({
        category,
        label: row.description || row.reference || otherAccount,
        amount: money(
          isInflow
            ? Math.abs(row.signed_balance)
            : -Math.abs(row.signed_balance),
        ),
        details: [row],
      });
    }
    const aggregateCash = (category) => {
      const map = new Map();
      cashLines
        .filter((line) => line.category === category)
        .forEach((line) => {
          if (!map.has(line.label))
            map.set(line.label, { label: line.label, amount: 0, details: [] });
          const item = map.get(line.label);
          item.amount += line.amount;
          item.details.push(...line.details);
        });
      return Array.from(map.values()).map((x) =>
        statementLine(x.label, x.amount, x.details, "cash ledger"),
      );
    };
    const operating = aggregateCash("operating");
    const investing = aggregateCash("investing");
    const financing = aggregateCash("financing");
    const netCashFlow = money(
      sumLines(operating) + sumLines(investing) + sumLines(financing),
    );

    res.json({
      from: statementFrom,
      to: statementTo,
      profit_loss: {
        revenue,
        contra_revenue: contraRevenue,
        cogs,
        operating_expenses: operatingExpenses,
        gross_revenue: grossRevenue,
        returns_allowances: returnsAllowances,
        net_revenue: netRevenue,
        cost_of_sales: costOfSales,
        gross_profit: grossProfit,
        total_operating_expenses: totalOperatingExpenses,
        net_profit: netProfit,
      },
      balance_sheet: {
        current_assets: currentAssets,
        non_current_assets: nonCurrentAssets,
        current_liabilities: currentLiabilities,
        equity,
        total_current_assets: totalCurrentAssets,
        total_non_current_assets: totalNonCurrentAssets,
        total_assets: totalAssets,
        total_liabilities: totalLiabilities,
        total_equity: totalEquity,
        total_liabilities_and_equity: money(totalLiabilities + totalEquity),
        balance_check: money(totalAssets - totalLiabilities - totalEquity),
      },
      cash_flow: {
        operating,
        investing,
        financing,
        net_operating_cash_flow: sumLines(operating),
        net_investing_cash_flow: sumLines(investing),
        net_financing_cash_flow: sumLines(financing),
        net_cash_flow: netCashFlow,
      },
      controls: {
        journal_lines: periodRows.length,
        journal_entries: new Set(periodRows.map((row) => row.id)).size,
        inventory_items: Number(inventoryValue.rows[0]?.items || 0),
        fixed_assets: Number(assetsSummary.rows[0]?.count || 0),
        note: "Statements are mainly ledger-based; inventory and fixed assets use their subledgers when opening journals are missing.",
      },
    });
  } catch (err) {
    console.error("accounting statements GET:", err);
    res
      .status(500)
      .json({ error: err.message || "Failed to build accounting statements" });
  }
});

app.get("/api/journal-entries", requireAuth, async (req, res) => {
  const { module, department_id } = req.query;
  try {
    await ensureJournalEntryTypes();
    let q = `
      SELECT je.*, d.name AS department_name, d.type AS department_type
      FROM journal_entries je
      LEFT JOIN departments d ON d.id = je.department_id
    `;
    const v = [];
    const conditions = [];
    if (module) {
      v.push(module);
      conditions.push(`je.module=$${v.length}`);
    }
    if (!req.isManagement) {
      if (!req.user.department_id) return res.json([]);
      v.push(req.user.department_id);
      conditions.push(`je.department_id=$${v.length}`);
    } else if (department_id && department_id !== "all") {
      v.push(department_id);
      conditions.push(`je.department_id=$${v.length}`);
    }
    if (conditions.length) q += ` WHERE ${conditions.join(" AND ")}`;
    q += " ORDER BY je.entry_date DESC, je.id DESC LIMIT 500";
    res.json((await pool.query(q, v)).rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/journal-entries", requireAuth, async (req, res) => {
  const {
    entry_date,
    reference,
    description,
    debit_account_id,
    credit_account_id,
    amount,
    entry_type,
    department_id,
  } = req.body;
  const client = await pool.connect();
  try {
    requireJournalEntryRole(req);
    await ensureJournalEntryTypes();
    await ensureChartOfAccountsTable(client);
    const debitAccount = await getChartAccount(client, debit_account_id);
    const creditAccount = await getChartAccount(client, credit_account_id);
    if (Number(debitAccount.id) === Number(creditAccount.id)) {
      throw httpError(400, "Debit and credit accounts must be different");
    }
    const entryAmount = money(amount);
    if (entryAmount <= 0)
      throw httpError(400, "Journal amount must be positive");
    const entryDate = entry_date || todaySql();
    if (Number.isNaN(Date.parse(entryDate))) {
      throw httpError(400, "Journal date is invalid");
    }
    const journalReference =
      String(reference || "").trim() ||
      `MAN-${Date.now().toString().slice(-8)}`;
    const journalDescription =
      String(description || "").trim() || "Manual journal correction";
    const type = entry_type === "correction" ? "correction" : "manual";
    if (req.isManagement && !department_id) {
      throw httpError(400, "Select a department for this journal entry");
    }
    const journalDepartmentId = req.isManagement
      ? department_id || null
      : req.user.department_id || null;
    if (journalDepartmentId) {
      const department = await getDepartmentContext(
        client,
        journalDepartmentId,
      );
      if (!department || department.is_active === false) {
        throw httpError(400, "Journal department is inactive or missing");
      }
    }

    await client.query("BEGIN");
    const { rows } = await client.query(
      `INSERT INTO journal_entries
         (entry_date, reference, description, debit_account, credit_account,
          amount, entry_type, module, department_id)
       VALUES ($1,$2,$3,$4,$5,$6,$7,'manual',$8)
       RETURNING *`,
      [
        entryDate,
        journalReference,
        journalDescription,
        debitAccount.name,
        creditAccount.name,
        entryAmount,
        type,
        journalDepartmentId,
      ],
    );
    const journal = rows[0];
    await client.query(
      `INSERT INTO journal_lines (journal_id, account_id, debit, credit)
       VALUES ($1,$2,$3,0), ($1,$4,0,$3)`,
      [journal.id, debitAccount.id, entryAmount, creditAccount.id],
    );
    await client.query("COMMIT");

    await logActivity({
      userId: req.user.id,
      username: req.user.username,
      fullName: req.user.full_name,
      departmentId: journalDepartmentId || req.user.department_id,
      action: "MANUAL_JOURNAL_ENTRY",
      module: "accounting",
      reference: journalReference,
      description: `${journalDescription}: DR ${debitAccount.name} / CR ${creditAccount.name}`,
      amount: entryAmount,
      ip: req.ip,
    });

    res.status(201).json({
      ...journal,
      lines: [
        {
          account_id: debitAccount.id,
          account_name: debitAccount.name,
          debit: entryAmount,
          credit: 0,
        },
        {
          account_id: creditAccount.id,
          account_name: creditAccount.name,
          debit: 0,
          credit: entryAmount,
        },
      ],
    });
  } catch (err) {
    await client.query("ROLLBACK").catch(() => {});
    const status = err.status || 500;
    res
      .status(status)
      .json({ error: err.message || "Failed to post journal entry" });
  } finally {
    client.release();
  }
});

// ================================================================
// ASSETS
// ================================================================
app.get("/api/assets/summary", requireAuth, async (req, res) => {
  try {
    const r = await pool.query(
      `SELECT COUNT(*) AS count, COALESCE(SUM(purchase_price),0) AS total_cost, COALESCE(SUM(current_value),0) AS total_value FROM assets`,
    );
    res.json(r.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get("/api/assets", requireAuth, async (req, res) => {
  try {
    res.json(
      (await pool.query("SELECT * FROM assets ORDER BY asset_name ASC")).rows,
    );
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/assets", requireAuth, async (req, res) => {
  const {
    asset_name,
    serial_no,
    category,
    purchase_date,
    purchase_price,
    current_value,
    depreciation_rate,
    location,
    condition,
  } = req.body;
  if (!asset_name || !purchase_price)
    return res
      .status(400)
      .json({ error: "asset_name and purchase_price required" });
  try {
    const r = await pool.query(
      `INSERT INTO assets (asset_name,serial_no,category,purchase_date,purchase_price,current_value,depreciation_rate,location,condition)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`,
      [
        asset_name,
        serial_no || null,
        category || "Equipment",
        purchase_date || null,
        Number(purchase_price),
        Number(current_value) || Number(purchase_price),
        Number(depreciation_rate) || 10,
        location || null,
        condition || "good",
      ],
    );
    res.status(201).json(r.rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ================================================================
// SETTINGS ROUTES  — add these into your index.js
// (paste just before the app.listen line at the bottom)
// ================================================================

// ── GET /api/settings  ─────────────────────────────────────────
// Returns company info + appearance colors + permission matrix.
// All authenticated users can read settings (used by Sidebar, etc.)
app.put("/api/settings", requireAuth, requireAdmin, async (req, res) => {
  const updates = req.body; // { company_name: "...", sidebar_bg: "#...", ... }
  if (!updates || typeof updates !== "object" || !Object.keys(updates).length) {
    return res.status(400).json({ error: "No settings provided" });
  }
  try {
    await ensureAppSettingsTable(pool);
    for (const [key, value] of Object.entries(updates)) {
      const serialized =
        typeof value === "object" ? JSON.stringify(value) : String(value);

      await pool.query(
        `INSERT INTO app_settings (key, value, updated_at)
         VALUES ($1, $2, NOW())
         ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
        [key, serialized],
      );
    }

    // Log the action
    await logActivity({
      userId: req.user.id,
      username: req.user.username,
      fullName: req.user.full_name,
      action: "UPDATE_SETTINGS",
      module: "settings",
      description: `Updated settings: ${Object.keys(updates).join(", ")}`,
      ip: req.ip,
    });

    res.json({ message: "Settings saved" });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── PUT /api/settings/permissions  ─────────────────────────────
// Saves the full permission matrix as a single JSON blob.
// Admin only.
app.put(
  "/api/settings/permissions",
  requireAuth,
  requireAdmin,
  async (req, res) => {
    const { permissions } = req.body;
    if (!permissions || typeof permissions !== "object") {
      return res.status(400).json({ error: "permissions object required" });
    }
    try {
      await ensureAppSettingsTable(pool);
      await pool.query(
        `INSERT INTO app_settings (key, value, updated_at)
       VALUES ('permissions', $1, NOW())
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = NOW()`,
        [JSON.stringify(permissions)],
      );

      await logActivity({
        userId: req.user.id,
        username: req.user.username,
        fullName: req.user.full_name,
        action: "UPDATE_SETTINGS",
        module: "settings",
        description: "Updated role permission matrix",
        ip: req.ip,
      });

      res.json({ message: "Permissions saved" });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },
);

// ── POST /api/auth/change-password  ────────────────────────────
// Lets the currently logged-in user change their own password.
app.post("/api/auth/change-password", requireAuth, async (req, res) => {
  const { current_password, new_password } = req.body;
  if (!current_password || !new_password) {
    return res
      .status(400)
      .json({ error: "current_password and new_password are required" });
  }
  if (new_password.length < 6) {
    return res
      .status(400)
      .json({ error: "New password must be at least 6 characters" });
  }
  try {
    // Fetch the user's current hash from DB
    const r = await pool.query(
      "SELECT password_hash FROM users WHERE id = $1",
      [req.user.id],
    );
    if (!r.rows.length) {
      return res.status(404).json({ error: "User not found" });
    }

    // Verify the current password
    const match = await bcrypt.compare(
      current_password,
      r.rows[0].password_hash,
    );
    if (!match) {
      return res.status(401).json({ error: "Current password is incorrect" });
    }

    // Hash and save new password
    const newHash = await bcrypt.hash(new_password, SALT_ROUNDS);
    await pool.query("UPDATE users SET password_hash = $1 WHERE id = $2", [
      newHash,
      req.user.id,
    ]);

    await logActivity({
      userId: req.user.id,
      username: req.user.username,
      fullName: req.user.full_name,
      action: "CHANGE_PASSWORD",
      module: "settings",
      description: `${req.user.full_name} changed their own password`,
      ip: req.ip,
    });

    res.json({ message: "Password changed successfully" });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ── POST /api/users/:id/reset-password  ────────────────────────
// Admin resets another user's password (no current-password needed).
app.post(
  "/api/users/:id/reset-password",
  requireAuth,
  requireAdmin,
  async (req, res) => {
    const { id } = req.params;
    const { new_password } = req.body;
    if (!new_password || new_password.length < 6) {
      return res
        .status(400)
        .json({ error: "new_password must be at least 6 characters" });
    }
    try {
      const userRes = await pool.query(
        "SELECT full_name, username FROM users WHERE id = $1",
        [id],
      );
      if (!userRes.rows.length) {
        return res.status(404).json({ error: "User not found" });
      }
      const targetUser = userRes.rows[0];
      const hash = await bcrypt.hash(new_password, SALT_ROUNDS);
      await pool.query("UPDATE users SET password_hash = $1 WHERE id = $2", [
        hash,
        id,
      ]);

      await logActivity({
        userId: req.user.id,
        username: req.user.username,
        fullName: req.user.full_name,
        action: "RESET_PASSWORD",
        module: "settings",
        description: `Admin reset password for ${targetUser.full_name} (${targetUser.username})`,
        ip: req.ip,
      });

      res.json({ message: `Password reset for ${targetUser.full_name}` });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },
);

// ── GET /api/settings/users-permissions  ─────────────────────────
// Returns all non-admin users + their individual module overrides.
// Admin only.
app.get(
  "/api/settings/users-permissions",
  requireAuth,
  requireAdmin,
  async (req, res) => {
    try {
      // All active non-admin users
      const usersRes = await pool.query(
        `SELECT id, username, full_name, role
         FROM users
         WHERE is_active = true AND role != 'admin'
         ORDER BY full_name ASC`,
      );

      // All user-level overrides
      const overridesRes = await pool.query(
        "SELECT user_id, module, can_access FROM user_permissions",
      );

      // Build override map: { user_id: { module: boolean } }
      const overrideMap = {};
      overridesRes.rows.forEach((r) => {
        if (!overrideMap[r.user_id]) overrideMap[r.user_id] = {};
        overrideMap[r.user_id][r.module] = r.can_access;
      });

      const users = usersRes.rows.map((u) => ({
        ...u,
        overrides: overrideMap[u.id] || {},
      }));

      res.json(users);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },
);

// ── PUT /api/settings/users-permissions  ─────────────────────────
// Sets (or removes) a single module override for one user.
// Body: { user_id, module, can_access }
//   can_access = true/false  → set override
//   can_access = null        → remove override (revert to role default)
// Admin only.
app.put(
  "/api/settings/users-permissions",
  requireAuth,
  requireAdmin,
  async (req, res) => {
    const { user_id, module, can_access } = req.body;
    if (!user_id || !module) {
      return res.status(400).json({ error: "user_id and module are required" });
    }
    try {
      if (can_access === null || can_access === undefined) {
        // Remove override → user reverts to role default
        await pool.query(
          "DELETE FROM user_permissions WHERE user_id = $1 AND module = $2",
          [user_id, module],
        );
      } else {
        // Upsert override
        await pool.query(
          `INSERT INTO user_permissions (user_id, module, can_access)
           VALUES ($1, $2, $3)
           ON CONFLICT (user_id, module) DO UPDATE SET can_access = $3`,
          [user_id, module, can_access],
        );
      }

      await logActivity({
        userId: req.user.id,
        username: req.user.username,
        fullName: req.user.full_name,
        action: "UPDATE_USER_PERMISSION",
        module: "settings",
        description: `Set user ID ${user_id} permission: ${module} = ${can_access}`,
        ip: req.ip,
      });

      res.json({ message: "User permission updated" });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },
);

// ── DELETE /api/settings/users-permissions/:userId  ───────────────
// Removes ALL individual overrides for a user, reverting them
// entirely to their role's default permissions.
// Admin only.
app.delete(
  "/api/settings/users-permissions/:userId",
  requireAuth,
  requireAdmin,
  async (req, res) => {
    try {
      await pool.query("DELETE FROM user_permissions WHERE user_id = $1", [
        req.params.userId,
      ]);

      await logActivity({
        userId: req.user.id,
        username: req.user.username,
        fullName: req.user.full_name,
        action: "RESET_USER_PERMISSIONS",
        module: "settings",
        description: `Reset all permission overrides for user ID ${req.params.userId}`,
        ip: req.ip,
      });

      res.json({ message: "User permissions reset to role defaults" });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },
);

// ── UPDATE GET /api/settings to also return current user overrides ─
// REPLACE your existing GET /api/settings route with this version.
// The only addition is the userOverrides block at the bottom.
app.get("/api/settings", requireAuth, async (req, res) => {
  try {
    await ensureAppSettingsTable(pool);
    await migrateStoreSalesPermissions(pool);
    const r = await pool.query("SELECT key, value FROM app_settings");
    const settingsMap = {};
    r.rows.forEach(({ key, value }) => {
      try {
        settingsMap[key] = JSON.parse(value);
      } catch {
        settingsMap[key] = value;
      }
    });

    const permissions = settingsMap.permissions || null;
    delete settingsMap.permissions;
    delete settingsMap[STORE_SALES_PERMISSION_MIGRATION_KEY];

    // ← NEW: per-user overrides for the currently logged-in user
    const upr = await pool.query(
      "SELECT module, can_access FROM user_permissions WHERE user_id = $1",
      [req.user.id],
    );
    const userOverrides = {};
    upr.rows.forEach((r) => {
      userOverrides[r.module] = r.can_access;
    });

    res.json({ settings: settingsMap, permissions, userOverrides });
  } catch (err) {
    if (err.code === "42P01")
      return res.json({ settings: {}, permissions: null, userOverrides: {} });
    res.status(500).json({ error: err.message });
  }
});

// ================================================================
// LOCATIONS ROUTES
// ================================================================

app.get("/api/locations", requireAuth, async (req, res) => {
  try {
    await ensureDepartmentLocationTable(pool);
    const includeStats = req.query.include_stats === "true";
    const includeInactive = req.query.include_inactive === "true";
    const forTransfer = req.query.for_transfer === "true";
    if ((includeStats || includeInactive) && !canManageSystem(req.user)) {
      return res.status(403).json({ error: "Admin access required" });
    }
    const locationIds = await scopedLocationIds(pool, req);
    const values = [];
    const where = [];
    if (!includeInactive) where.push("l.is_active = true");
    if (forTransfer) {
      const scopedIds = locationIds || [];
      const ownLocationSql = req.isManagement
        ? "true"
        : `l.id = ANY($1::int[])`;
      const transferValues = req.isManagement ? [] : [scopedIds];
      const transferWhere = where.length ? `WHERE ${where.join(" AND ")}` : "";
      const { rows } = await pool.query(
        `SELECT
           l.id,
           l.name,
           l.type,
           l.address,
           l.is_active,
           dep.department_id,
           dep.department_name,
           dep.department_type,
           ${ownLocationSql} AS is_user_department_location
         FROM locations l
         LEFT JOIN LATERAL (
           SELECT d.id AS department_id,
                  d.name AS department_name,
                  d.type AS department_type
           FROM department_locations dl
           JOIN departments d ON d.id = dl.department_id
           WHERE dl.location_id = l.id
             AND d.is_active = true
           ORDER BY dl.is_primary DESC, d.name ASC, d.id ASC
           LIMIT 1
         ) dep ON true
         ${transferWhere}
         ORDER BY dep.department_name ASC NULLS LAST, l.name ASC`,
        transferValues,
      );
      return res.json(rows);
    }
    if (locationIds?.length) {
      values.push(locationIds);
      where.push(
        `(l.id = ANY($${values.length}::int[]) OR l.type IN ('store', 'warehouse'))`,
      );
    }
    const whereSql = where.length ? `WHERE ${where.join(" AND ")}` : "";
    const { rows } = includeStats
      ? await pool.query(
          `SELECT
             l.id,
             l.name,
             l.type,
             l.address,
             l.is_active,
             COALESCE(COUNT(sl.part_id) FILTER (WHERE COALESCE(sl.quantity, 0) > 0), 0)::int AS total_items,
             COALESCE(SUM(sl.quantity), 0) AS total_quantity,
             COALESCE(SUM(sl.quantity * i.cost_price), 0) AS total_value,
             (
               NOT EXISTS (SELECT 1 FROM stock_levels sl2 WHERE sl2.location_id = l.id AND COALESCE(sl2.quantity, 0) <> 0)
               AND NOT EXISTS (SELECT 1 FROM stock_movements sm WHERE sm.location_id = l.id)
               AND NOT EXISTS (SELECT 1 FROM purchases p WHERE p.location_id = l.id)
               AND NOT EXISTS (SELECT 1 FROM purchase_orders po WHERE po.target_location_id = l.id)
               AND NOT EXISTS (SELECT 1 FROM transfers t WHERE t.from_location_id = l.id OR t.to_location_id = l.id)
               AND NOT EXISTS (SELECT 1 FROM departments d WHERE d.location_id = l.id)
               AND NOT EXISTS (SELECT 1 FROM department_locations dl WHERE dl.location_id = l.id)
             ) AS can_delete
           FROM locations l
           LEFT JOIN stock_levels sl ON sl.location_id = l.id
           LEFT JOIN inventory i ON i.id = sl.part_id
           ${whereSql}
           GROUP BY l.id
           ORDER BY l.name ASC`,
          values,
        )
      : await pool.query(
          `SELECT id, name, type, address, is_active
           FROM locations l
           ${whereSql}
           ORDER BY name ASC`,
          values,
        );
    res.json(rows);
  } catch (err) {
    console.error("locations GET:", err);
    const status = err.status || 500;
    res
      .status(status)
      .json({ error: err.message || "Failed to fetch locations" });
  }
});

app.post("/api/locations", requireAuth, requireAdmin, async (req, res) => {
  const { name, type, address } = req.body;
  if (!name || !type) {
    return res.status(400).json({ error: "name and type are required" });
  }
  if (!["store", "shop", "warehouse"].includes(type)) {
    return res
      .status(400)
      .json({ error: "type must be store, shop, or warehouse" });
  }
  try {
    const { rows } = await pool.query(
      `INSERT INTO locations (name, type, address)
       VALUES ($1, $2, $3) RETURNING *`,
      [name.trim(), type, address || null],
    );
    res.status(201).json(rows[0]);
  } catch (err) {
    console.error("locations POST:", err);
    res.status(500).json({ error: "Failed to create location" });
  }
});

// ================================================================
// SUPPLIERS ROUTES
// ================================================================

let suppliersTableReady = false;

async function ensureSuppliersTable() {
  if (suppliersTableReady) return;

  await pool.query(`
    CREATE TABLE IF NOT EXISTS suppliers (
      id SERIAL PRIMARY KEY,
      name VARCHAR(255) NOT NULL UNIQUE,
      phone VARCHAR(80),
      email VARCHAR(255),
      address TEXT,
      contact_person VARCHAR(255),
      notes TEXT,
      is_active BOOLEAN NOT NULL DEFAULT true,
      created_at TIMESTAMP NOT NULL DEFAULT NOW(),
      updated_at TIMESTAMP NOT NULL DEFAULT NOW()
    )
  `);

  await pool.query(`
    ALTER TABLE suppliers
      ADD COLUMN IF NOT EXISTS contact_person VARCHAR(255),
      ADD COLUMN IF NOT EXISTS notes TEXT,
      ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ DEFAULT NOW()
  `);

  await pool.query(`
    UPDATE suppliers
    SET updated_at = COALESCE(updated_at, created_at, NOW())
    WHERE updated_at IS NULL
  `);

  suppliersTableReady = true;
}

app.get("/api/suppliers", requireAuth, async (req, res) => {
  try {
    await ensureSuppliersTable();
    const includeInactive = req.query.include_inactive === "true";
    const { rows } = await pool.query(
      `SELECT id, name, phone, email, address, contact_person, notes, is_active, created_at, updated_at
       FROM suppliers
       WHERE ($1::boolean = true OR is_active = true)
       ORDER BY name ASC`,
      [includeInactive],
    );
    res.json(rows);
  } catch (err) {
    console.error("suppliers GET:", err);
    res.status(500).json({ error: "Failed to fetch suppliers" });
  }
});

app.post("/api/suppliers", requireAuth, requireAdmin, async (req, res) => {
  const { name, phone, email, address, contact_person, notes } = req.body;
  if (!name?.trim()) {
    return res.status(400).json({ error: "Supplier name is required" });
  }

  try {
    await ensureSuppliersTable();
    const { rows } = await pool.query(
      `INSERT INTO suppliers (name, phone, email, address, contact_person, notes)
       VALUES ($1,$2,$3,$4,$5,$6)
       RETURNING *`,
      [
        name.trim(),
        phone || null,
        email || null,
        address || null,
        contact_person || null,
        notes || null,
      ],
    );

    await logActivity({
      userId: req.user.id,
      username: req.user.username,
      fullName: req.user.full_name,
      departmentId: req.user.department_id,
      action: "CREATE_SUPPLIER",
      module: "settings",
      reference: `SUP-${rows[0].id}`,
      description: `Created supplier: ${rows[0].name}`,
      ip: req.ip,
    });

    res.status(201).json(rows[0]);
  } catch (err) {
    if (err.code === "23505") {
      return res.status(409).json({ error: "Supplier already exists" });
    }
    console.error("suppliers POST:", err);
    res.status(500).json({ error: "Failed to create supplier" });
  }
});

app.put("/api/suppliers/:id", requireAuth, requireAdmin, async (req, res) => {
  const { id } = req.params;
  const { name, phone, email, address, contact_person, notes, is_active } =
    req.body;

  try {
    await ensureSuppliersTable();
    const { rows } = await pool.query(
      `UPDATE suppliers
       SET name = COALESCE($1, name),
           phone = $2,
           email = $3,
           address = $4,
           contact_person = $5,
           notes = $6,
           is_active = COALESCE($7, is_active),
           updated_at = NOW()
       WHERE id = $8
       RETURNING *`,
      [
        name?.trim() || null,
        phone || null,
        email || null,
        address || null,
        contact_person || null,
        notes || null,
        is_active,
        id,
      ],
    );
    if (!rows.length)
      return res.status(404).json({ error: "Supplier not found" });
    res.json(rows[0]);
  } catch (err) {
    if (err.code === "23505") {
      return res.status(409).json({ error: "Supplier already exists" });
    }
    console.error("suppliers PUT:", err);
    res.status(500).json({ error: "Failed to update supplier" });
  }
});

app.put("/api/locations/:id", requireAuth, requireAdmin, async (req, res) => {
  const { id } = req.params;
  const { name, type, address, is_active } = req.body;
  if (type !== undefined && !["store", "shop", "warehouse"].includes(type)) {
    return res
      .status(400)
      .json({ error: "type must be store, shop, or warehouse" });
  }
  try {
    const sets = [];
    const values = [];
    if (name !== undefined) {
      if (!name.trim())
        return res.status(400).json({ error: "name is required" });
      values.push(name.trim());
      sets.push(`name = $${values.length}`);
    }
    if (type !== undefined) {
      values.push(type);
      sets.push(`type = $${values.length}`);
    }
    if (address !== undefined) {
      values.push(address || null);
      sets.push(`address = $${values.length}`);
    }
    if (is_active !== undefined) {
      values.push(Boolean(is_active));
      sets.push(`is_active = $${values.length}`);
    }
    if (!sets.length)
      return res.status(400).json({ error: "Nothing to update" });
    values.push(id);
    const { rows } = await pool.query(
      `UPDATE locations
       SET ${sets.join(", ")}
       WHERE id = $${values.length}
       RETURNING *`,
      values,
    );
    if (!rows.length)
      return res.status(404).json({ error: "Location not found" });
    res.json(rows[0]);
  } catch (err) {
    console.error("locations PUT:", err);
    if (err.code === "23505")
      return res
        .status(409)
        .json({ error: "A location with this name already exists" });
    res.status(500).json({ error: err.message || "Failed to update location" });
  }
});

app.delete(
  "/api/locations/:id",
  requireAuth,
  requireAdmin,
  async (req, res) => {
    const { id } = req.params;
    try {
      await ensureDepartmentLocationTable(pool);
      const usage = await pool.query(
        `SELECT
         EXISTS (SELECT 1 FROM stock_levels WHERE location_id = $1 AND COALESCE(quantity, 0) <> 0) AS has_stock,
         EXISTS (SELECT 1 FROM stock_movements WHERE location_id = $1) AS has_movements,
         EXISTS (SELECT 1 FROM purchases WHERE location_id = $1) AS has_purchases,
         EXISTS (SELECT 1 FROM purchase_orders WHERE target_location_id = $1) AS has_purchase_orders,
         EXISTS (SELECT 1 FROM transfers WHERE from_location_id = $1 OR to_location_id = $1) AS has_transfers,
         EXISTS (SELECT 1 FROM departments WHERE location_id = $1) AS has_department,
         EXISTS (SELECT 1 FROM department_locations WHERE location_id = $1) AS has_department_link`,
        [id],
      );
      const flags = usage.rows[0];
      const inUse = Object.values(flags).some(Boolean);
      if (inUse) {
        return res.status(409).json({
          error:
            "This store is already used by stock, movements, purchases, transfers, or departments. Remove those links before deleting.",
        });
      }
      const deleted = await pool.query(
        "DELETE FROM locations WHERE id = $1 RETURNING id",
        [id],
      );
      if (!deleted.rows.length)
        return res.status(404).json({ error: "Location not found" });
      res.json({ message: "Location deleted" });
    } catch (err) {
      console.error("locations DELETE:", err);
      res
        .status(500)
        .json({ error: err.message || "Failed to delete location" });
    }
  },
);

// ================================================================
// PURCHASE RECEIVING ROUTES
// ================================================================

let purchasesTablesReady = false;

async function ensurePurchasesTables() {
  if (purchasesTablesReady) return;

  await pool.query(`
    CREATE TABLE IF NOT EXISTS purchases (
      id SERIAL PRIMARY KEY,
      purchase_number TEXT NOT NULL UNIQUE,
      supplier TEXT NOT NULL,
      location_id INTEGER REFERENCES locations(id),
      total_amount DECIMAL(15, 2) NOT NULL DEFAULT 0,
      amount_paid DECIMAL(15, 2) NOT NULL DEFAULT 0,
      payment_status TEXT NOT NULL DEFAULT 'credit',
      payment_method TEXT,
      notes TEXT,
      created_by TEXT,
      created_at TIMESTAMPTZ DEFAULT NOW()
    )
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS purchase_items (
      id SERIAL PRIMARY KEY,
      purchase_id INTEGER REFERENCES purchases(id) ON DELETE CASCADE,
      part_id INTEGER REFERENCES inventory(id),
      part_name TEXT NOT NULL,
      quantity DECIMAL(15, 2) NOT NULL,
      unit_cost DECIMAL(15, 2) NOT NULL,
      subtotal DECIMAL(15, 2) NOT NULL
    )
  `);

  purchasesTablesReady = true;
}

async function generatePurchaseNumber(client) {
  const year = new Date().getFullYear();
  await client.query("LOCK TABLE purchases IN SHARE ROW EXCLUSIVE MODE");
  const res = await client.query(
    `SELECT COUNT(*) FROM purchases
     WHERE EXTRACT(YEAR FROM created_at) = $1`,
    [year],
  );
  const seq = String(Number(res.rows[0].count) + 1).padStart(4, "0");
  return `PUR-${year}-${seq}`;
}

app.get("/api/purchases", requireAuth, async (req, res) => {
  try {
    await ensurePurchasesTables();
    const locationIds = await scopedLocationIds(pool, req);
    const values = [];
    const where = locationIds?.length
      ? "WHERE p.location_id = ANY($1::int[])"
      : "";
    if (locationIds?.length) values.push(locationIds);
    const { rows } = await pool.query(
      `
      SELECT
        p.id,
        p.purchase_number,
        p.supplier,
        p.location_id,
        l.name AS location_name,
        p.total_amount,
        p.amount_paid,
        p.payment_status,
        p.payment_method,
        p.notes,
        p.created_by,
        p.created_at,
        COUNT(pi.id)::int AS item_count,
        COALESCE(
          json_agg(
            json_build_object(
              'id', pi.id,
              'part_id', pi.part_id,
              'part_name', pi.part_name,
              'quantity', pi.quantity,
              'unit_cost', pi.unit_cost,
              'subtotal', pi.subtotal
            )
            ORDER BY pi.id
          ) FILTER (WHERE pi.id IS NOT NULL),
          '[]'
        ) AS items
      FROM purchases p
      LEFT JOIN locations l ON l.id = p.location_id
      LEFT JOIN purchase_items pi ON pi.purchase_id = p.id
      ${where}
      GROUP BY p.id, l.name
      ORDER BY p.created_at DESC, p.id DESC
      LIMIT 300
    `,
      values,
    );
    res.json(rows);
  } catch (err) {
    console.error("purchases GET:", err);
    const status = err.status || 500;
    res
      .status(status)
      .json({ error: err.message || "Failed to fetch purchases" });
  }
});

app.post("/api/purchases", requireAuth, async (req, res) => {
  const {
    supplier,
    location_id,
    payment_method,
    amount_paid = 0,
    notes,
    items = [],
  } = req.body;

  if (
    !supplier?.trim() ||
    !location_id ||
    !Array.isArray(items) ||
    !items.length
  ) {
    return res.status(400).json({
      error: "supplier, location_id, and at least one item are required",
    });
  }

  await ensurePurchasesTables();
  await ensureInventoryAuditTables();
  await ensureInventoryPricingSchema(pool);
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const department = req.isManagement
      ? null
      : await requireUserDepartment(client, req, {
          requireLocation: true,
          allowedTypes: ["store"],
        });
    const effectiveLocationId = Number(location_id);
    if (department && !department.location_ids.includes(effectiveLocationId)) {
      throw httpError(
        403,
        "Store department can only purchase into managed locations",
      );
    }
    const purchaseNumber = await generatePurchaseNumber(client);
    const prepared = [];
    let total = 0;

    for (const raw of items) {
      const quantity = positiveQuantity(raw.quantity);
      const unitCost = money(raw.unit_cost);
      if (unitCost <= 0) throw httpError(400, "Unit cost must be positive");

      let partId = Number(raw.part_id || 0);
      let partName = raw.part_name?.trim();
      if (partId) {
        const invRes = await client.query(
          `SELECT id, part_name, quantity, cost_price, cost_two_price, selling_price
           FROM inventory
           WHERE id = $1
           FOR UPDATE`,
          [partId],
        );
        if (!invRes.rows.length)
          throw httpError(404, `Part ${partId} not found`);
        const inv = invRes.rows[0];
        partName = inv.part_name;
        const currentQty = Number(inv.quantity || 0);
        const currentCost = money(inv.cost_price);
        const weightedCost =
          currentQty + quantity > 0
            ? money(
                (currentQty * currentCost + quantity * unitCost) /
                  (currentQty + quantity),
              )
            : unitCost;
        const nextCostTwo = money(
          raw.cost_two_price ||
            inv.cost_two_price ||
            raw.selling_price ||
            inv.selling_price ||
            unitCost,
        );
        const nextSelling = money(
          raw.selling_price || inv.selling_price || nextCostTwo,
        );
        await client.query(
          `UPDATE inventory
           SET quantity = quantity + $1,
               cost_price = $2,
               cost_two_price = CASE WHEN $3 > 0 THEN $3 ELSE cost_two_price END,
               selling_price = CASE WHEN $4 > 0 THEN $4 ELSE selling_price END
           WHERE id = $5`,
          [quantity, weightedCost, nextCostTwo, nextSelling, partId],
        );
      } else {
        if (!partName)
          throw httpError(400, "New purchase items need part_name");
        const costTwoPrice = money(raw.cost_two_price || unitCost * 1.15);
        const sellPrice = money(raw.selling_price || costTwoPrice * 1.3);
        const created = await client.query(
          `INSERT INTO inventory
             (serial_no, part_name, item_group, part_number, brand, quantity, unit,
              cost_price, cost_two_price, selling_price)
           VALUES ($1, $2, $3, $4, $5, 0, $6, $7, $8, $9)
           RETURNING id, part_name`,
          [
            raw.serial_no?.trim() || null,
            partName.toUpperCase(),
            raw.item_group?.trim() || null,
            raw.part_number?.trim() || null,
            raw.brand?.trim() || null,
            raw.unit?.trim() || "pcs",
            unitCost,
            costTwoPrice,
            sellPrice,
          ],
        );
        partId = created.rows[0].id;
        partName = created.rows[0].part_name;
        await client.query(
          `UPDATE inventory SET quantity = quantity + $1 WHERE id = $2`,
          [quantity, partId],
        );
      }

      await client.query(
        `INSERT INTO stock_levels (part_id, location_id, quantity)
         VALUES ($1, $2, $3)
         ON CONFLICT (part_id, location_id)
         DO UPDATE SET
           quantity = stock_levels.quantity + $3,
           updated_at = NOW()`,
        [partId, effectiveLocationId, quantity],
      );
      await client.query(
        `INSERT INTO stock_movements
           (part_id, location_id, change_qty, reason, reference, performed_by)
         VALUES ($1, $2, $3, 'Purchase', $4, $5)`,
        [
          partId,
          effectiveLocationId,
          quantity,
          purchaseNumber,
          req.user?.username || "system",
        ],
      );

      const lineSubtotal = money(quantity * unitCost);
      total = money(total + lineSubtotal);
      prepared.push({ partId, partName, quantity, unitCost, lineSubtotal });
    }

    const paid = money(amount_paid);
    if (paid < 0 || paid > total) {
      throw httpError(
        400,
        "Amount paid must be between zero and total purchase",
      );
    }
    const paymentStatus =
      paid <= 0 ? "credit" : paid >= total ? "paid" : "partial";
    const purchaseRes = await client.query(
      `INSERT INTO purchases
         (purchase_number, supplier, location_id, total_amount, amount_paid,
          payment_status, payment_method, notes, created_by)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)
       RETURNING id`,
      [
        purchaseNumber,
        supplier.trim(),
        effectiveLocationId,
        total,
        paid,
        paymentStatus,
        payment_method || null,
        notes || null,
        req.user?.username || "system",
      ],
    );
    const purchaseId = purchaseRes.rows[0].id;

    for (const item of prepared) {
      await client.query(
        `INSERT INTO purchase_items
           (purchase_id, part_id, part_name, quantity, unit_cost, subtotal)
         VALUES ($1,$2,$3,$4,$5,$6)`,
        [
          purchaseId,
          item.partId,
          item.partName,
          item.quantity,
          item.unitCost,
          item.lineSubtotal,
        ],
      );
    }

    const payable = money(total - paid);
    await postJournalEntries(
      [
        paid > 0 && {
          date: todaySql(),
          reference: purchaseNumber,
          description: `Purchase received from ${supplier}`,
          debit: "Inventory",
          credit: payment_method === "bank_transfer" ? "Bank" : "Cash on Hand",
          amount: paid,
          type: "purchase",
          module: "inventory",
          departmentId: department?.id || req.user.department_id || null,
        },
        payable > 0 && {
          date: todaySql(),
          reference: purchaseNumber,
          description: `Supplier payable for ${supplier}`,
          debit: "Inventory",
          credit: "Accounts Payable",
          amount: payable,
          type: "purchase",
          module: "inventory",
          departmentId: department?.id || req.user.department_id || null,
        },
      ].filter(Boolean),
      client,
    );

    await client.query("COMMIT");
    await logActivity({
      userId: req.user.id,
      username: req.user.username,
      fullName: req.user.full_name,
      departmentId: req.user.department_id,
      action: "PURCHASE_RECEIPT",
      module: "inventory",
      reference: purchaseNumber,
      description: `Recorded purchase from ${supplier}`,
      amount: total,
      ip: req.ip,
    });

    res.status(201).json({
      id: purchaseId,
      purchase_number: purchaseNumber,
      total_amount: total,
      amount_paid: paid,
      payment_status: paymentStatus,
    });
  } catch (err) {
    await client.query("ROLLBACK");
    const status = err.status || 500;
    res.status(status).json({ error: err.message });
  } finally {
    client.release();
  }
});

// ================================================================
// TRANSFERS ROUTES
// ================================================================

app.get("/api/transfers", requireAuth, async (req, res) => {
  try {
    await ensureInventoryPricingSchema(pool);
    await ensureDepartmentLocationTable(pool);
    const values = [];
    const conditions = [];

    const canSeeAllTransfers =
      req.isManagement ||
      req.user?.role === "admin" ||
      req.user?.role === "manager" ||
      req.user?.department_type === "management";

    if (!canSeeAllTransfers) {
      if (!req.user.department_id) return res.json([]);

      values.push(req.user.department_id);
      conditions.push(`
    (
      COALESCE(t.from_department_id, fdl.id, fdd.id) = $${values.length}
      OR COALESCE(t.to_department_id, tdl.id, tdd.id) = $${values.length}
      OR t.requested_by_department_id = $${values.length}
    )
  `);
    }

    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";

    const { rows } = await pool.query(
      `
      SELECT
        t.id,
        fl.name AS from_location,
        tl.name AS to_location,
        t.from_location_id,
        t.to_location_id,
        inv.part_name,
        t.part_id,
        t.quantity,
        t.status,
        t.notes,
        t.created_by,
        t.confirmed_by,
        t.created_at,
        t.updated_at,
        t.unit_cost,
        t.transfer_amount,

        COALESCE(t.from_department_id, fdl.id, fdd.id) AS from_department_id,
        COALESCE(fd.name, fdl.name, fdd.name) AS from_department_name,

        COALESCE(t.to_department_id, tdl.id, tdd.id) AS to_department_id,
        COALESCE(td.name, tdl.name, tdd.name) AS to_department_name,

        t.requested_by_department_id,
        rd.name AS requested_by_department_name,

        t.approved_quantity,
        t.approved_by,
        t.approved_at,
        t.rejected_by,
        t.rejected_at,
        t.confirmed_at,

        au.full_name AS approved_by_name,
        ru.full_name AS rejected_by_name,
        cu.full_name AS confirmed_by_name

      FROM transfers t
      JOIN locations fl ON fl.id = t.from_location_id
      JOIN locations tl ON tl.id = t.to_location_id
      JOIN inventory inv ON inv.id = t.part_id

      LEFT JOIN LATERAL (
        SELECT d.id, d.name
        FROM department_locations dl
        JOIN departments d ON d.id = dl.department_id
        WHERE dl.location_id = t.from_location_id
          AND d.is_active = true
        ORDER BY dl.is_primary DESC, d.id ASC
        LIMIT 1
      ) fdl ON true
      LEFT JOIN LATERAL (
        SELECT d.id, d.name
        FROM departments d
        WHERE d.location_id = t.from_location_id
          AND d.is_active = true
        ORDER BY d.id ASC
        LIMIT 1
      ) fdd ON true
      LEFT JOIN LATERAL (
        SELECT d.id, d.name
        FROM department_locations dl
        JOIN departments d ON d.id = dl.department_id
        WHERE dl.location_id = t.to_location_id
          AND d.is_active = true
        ORDER BY dl.is_primary DESC, d.id ASC
        LIMIT 1
      ) tdl ON true
      LEFT JOIN LATERAL (
        SELECT d.id, d.name
        FROM departments d
        WHERE d.location_id = t.to_location_id
          AND d.is_active = true
        ORDER BY d.id ASC
        LIMIT 1
      ) tdd ON true

      LEFT JOIN departments fd ON fd.id = t.from_department_id
      LEFT JOIN departments td ON td.id = t.to_department_id
      LEFT JOIN departments rd ON rd.id = t.requested_by_department_id

      LEFT JOIN users au ON au.username = t.approved_by OR au.id::text = t.approved_by
      LEFT JOIN users ru ON ru.username = t.rejected_by OR ru.id::text = t.rejected_by
      LEFT JOIN users cu ON cu.username = t.confirmed_by OR cu.id::text = t.confirmed_by

      ${where}
      ORDER BY t.created_at DESC
      LIMIT 200
      `,
      values,
    );

    res.json(rows);
  } catch (err) {
    console.error("transfers GET:", err);
    const status = err.status || 500;
    res
      .status(status)
      .json({ error: err.message || "Failed to fetch transfers" });
  }
});

app.get("/api/internal-transfer-ledger", requireAuth, async (req, res) => {
  const { department_id } = req.query;
  try {
    await ensureInventoryPricingSchema(pool);
    const department = req.user?.department_id
      ? await getDepartmentContext(pool, req.user.department_id)
      : null;
    const values = [];
    const conditions = [];
    if (req.isManagement) {
      if (department_id && department_id !== "all") {
        values.push(department_id);
        conditions.push(
          `(itl.from_department_id = $${values.length} OR itl.to_department_id = $${values.length})`,
        );
      }
    } else if (department?.id) {
      values.push(department.id);
      conditions.push(
        `(itl.from_department_id = $${values.length} OR itl.to_department_id = $${values.length})`,
      );
    } else {
      conditions.push("false");
    }
    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    const { rows } = await pool.query(
      `SELECT
         itl.id,
         itl.reference,
         itl.from_department_id,
         itl.to_department_id,
         fd.name AS from_department,
         fd.type AS from_department_type,
         td.name AS to_department,
         td.type AS to_department_type,
         inv.part_name,
         itl.quantity,
         itl.unit_cost,
         itl.amount,
         itl.status,
         itl.accounting_enabled,
         itl.accounting_posted_at,
         itl.created_at,
         itl.confirmed_at
       FROM internal_transfer_ledger itl
       LEFT JOIN departments fd ON fd.id = itl.from_department_id
       LEFT JOIN departments td ON td.id = itl.to_department_id
       LEFT JOIN inventory inv ON inv.id = itl.part_id
       ${where}
       ORDER BY itl.created_at DESC
       LIMIT 300`,
      values,
    );
    res.json(rows);
  } catch (err) {
    console.error("internal transfer ledger GET:", err);
    const status = err.status || 500;
    res
      .status(status)
      .json({ error: err.message || "Failed to fetch internal transfers" });
  }
});

async function transferFullRow(db, transferId) {
  const { rows } = await db.query(
    `SELECT
       t.id,
       fl.name AS from_location,
       tl.name AS to_location,
       t.from_location_id,
       t.to_location_id,
       inv.part_name,
       t.part_id,
       t.quantity,
       t.status,
       t.notes,
       t.created_by,
       t.confirmed_by,
       t.created_at,
       t.updated_at,
       t.unit_cost,
       t.transfer_amount,
       COALESCE(t.from_department_id, fdl.id, fdd.id) AS from_department_id,
       COALESCE(fd.name, fdl.name, fdd.name) AS from_department_name,
       COALESCE(t.to_department_id, tdl.id, tdd.id) AS to_department_id,
       COALESCE(td.name, tdl.name, tdd.name) AS to_department_name,
       t.requested_by_department_id,
       rd.name AS requested_by_department_name,
       t.approved_quantity,
       t.approved_by,
       t.approved_at,
       t.rejected_by,
       t.rejected_at,
       t.confirmed_at
     FROM transfers t
     JOIN locations fl ON fl.id = t.from_location_id
     JOIN locations tl ON tl.id = t.to_location_id
     JOIN inventory inv ON inv.id = t.part_id
     LEFT JOIN LATERAL (
       SELECT d.id, d.name
       FROM department_locations dl
       JOIN departments d ON d.id = dl.department_id
       WHERE dl.location_id = t.from_location_id
         AND d.is_active = true
       ORDER BY dl.is_primary DESC, d.id ASC
       LIMIT 1
     ) fdl ON true
     LEFT JOIN LATERAL (
       SELECT d.id, d.name
       FROM departments d
       WHERE d.location_id = t.from_location_id
         AND d.is_active = true
       ORDER BY d.id ASC
       LIMIT 1
     ) fdd ON true
     LEFT JOIN LATERAL (
       SELECT d.id, d.name
       FROM department_locations dl
       JOIN departments d ON d.id = dl.department_id
       WHERE dl.location_id = t.to_location_id
         AND d.is_active = true
       ORDER BY dl.is_primary DESC, d.id ASC
       LIMIT 1
     ) tdl ON true
     LEFT JOIN LATERAL (
       SELECT d.id, d.name
       FROM departments d
       WHERE d.location_id = t.to_location_id
         AND d.is_active = true
       ORDER BY d.id ASC
       LIMIT 1
     ) tdd ON true
     LEFT JOIN departments fd ON fd.id = t.from_department_id
     LEFT JOIN departments td ON td.id = t.to_department_id
     LEFT JOIN departments rd ON rd.id = t.requested_by_department_id
     WHERE t.id = $1`,
    [transferId],
  );
  return rows[0] || null;
}

async function resolveTransferDepartments(db, fromLocationId, toLocationId) {
  await ensureDepartmentLocationTable(db);
  const { rows } = await db.query(
    `WITH location_departments AS (
       SELECT
         dl.location_id,
         dl.department_id,
         dl.is_primary,
         0 AS priority
       FROM department_locations dl
       JOIN departments d ON d.id = dl.department_id
       WHERE dl.location_id IN ($1, $2)
         AND d.is_active = true

       UNION ALL

       SELECT
         d.location_id,
         d.id AS department_id,
         true AS is_primary,
         1 AS priority
       FROM departments d
       WHERE d.location_id IN ($1, $2)
         AND d.is_active = true
     ),
     ranked AS (
       SELECT
         location_id,
         department_id,
         ROW_NUMBER() OVER (
           PARTITION BY location_id
           ORDER BY priority ASC, is_primary DESC, department_id ASC
         ) AS rn
       FROM location_departments
     )
     SELECT
       MAX(CASE WHEN location_id = $1 AND rn = 1 THEN department_id END) AS from_department_id,
       MAX(CASE WHEN location_id = $2 AND rn = 1 THEN department_id END) AS to_department_id
     FROM ranked`,
    [fromLocationId, toLocationId],
  );
  return {
    fromDepartmentId: rows[0]?.from_department_id || null,
    toDepartmentId: rows[0]?.to_department_id || null,
  };
}

async function hydrateTransferDepartments(db, transfer) {
  if (!transfer || (transfer.from_department_id && transfer.to_department_id)) {
    return transfer;
  }
  const { fromDepartmentId, toDepartmentId } = await resolveTransferDepartments(
    db,
    Number(transfer.from_location_id),
    Number(transfer.to_location_id),
  );
  const nextFromDepartmentId =
    transfer.from_department_id || fromDepartmentId || null;
  const nextToDepartmentId = transfer.to_department_id || toDepartmentId || null;

  if (
    nextFromDepartmentId !== transfer.from_department_id ||
    nextToDepartmentId !== transfer.to_department_id
  ) {
    await db.query(
      `UPDATE transfers
       SET from_department_id = $1,
           to_department_id = $2,
           updated_at = NOW()
       WHERE id = $3`,
      [nextFromDepartmentId, nextToDepartmentId, transfer.id],
    );
  }

  return {
    ...transfer,
    from_department_id: nextFromDepartmentId,
    to_department_id: nextToDepartmentId,
  };
}

async function deductTransferStock(client, transfer, quantity, performedBy) {
  const qty = positiveQuantity(quantity);
  const sourceStockRes = await client.query(
    `SELECT quantity
     FROM stock_levels
     WHERE part_id = $1 AND location_id = $2
     FOR UPDATE`,
    [transfer.part_id, transfer.from_location_id],
  );
  const sourceQty = Number(sourceStockRes.rows[0]?.quantity || 0);
  if (sourceQty < qty) {
    throw httpError(
      409,
      `Insufficient source location stock. Available: ${sourceQty}`,
    );
  }

  const globalStockRes = await client.query(
    `SELECT quantity, part_name
     FROM inventory
     WHERE id = $1
     FOR UPDATE`,
    [transfer.part_id],
  );
  if (!globalStockRes.rows.length) throw httpError(404, "Part not found");
  const globalQty = Number(globalStockRes.rows[0].quantity || 0);
  if (globalQty < qty) {
    throw httpError(409, `Insufficient stock. Available: ${globalQty}`);
  }

  await client.query(
    `UPDATE inventory SET quantity = quantity - $1 WHERE id = $2`,
    [qty, transfer.part_id],
  );
  await client.query(
    `UPDATE stock_levels
     SET quantity = quantity - $1,
         updated_at = NOW()
     WHERE part_id = $2 AND location_id = $3`,
    [qty, transfer.part_id, transfer.from_location_id],
  );
  await client.query(
    `INSERT INTO stock_movements
       (part_id, location_id, change_qty, reason, reference, performed_by)
     VALUES ($1, $2, $3, 'Transfer Out', $4, $5)`,
    [
      transfer.part_id,
      transfer.from_location_id,
      -qty,
      `TRF-${transfer.id}`,
      performedBy || "system",
    ],
  );
}

async function postApprovedTransferLedger(client, transfer, quantity) {
  const qty = positiveQuantity(quantity);
  const unitCost = money(transfer.unit_cost);
  const amount = money(transfer.transfer_amount || qty * unitCost);
  if (amount <= 0) return;

  await client.query(
    `INSERT INTO internal_transfer_ledger
       (transfer_id, reference, from_department_id, to_department_id, part_id,
        quantity, unit_cost, amount, status, accounting_enabled)
      VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'in_transit',false)
      ON CONFLICT (reference) DO UPDATE SET
        from_department_id = EXCLUDED.from_department_id,
        to_department_id = EXCLUDED.to_department_id,
        quantity = EXCLUDED.quantity,
        unit_cost = EXCLUDED.unit_cost,
        amount = EXCLUDED.amount,
        status = EXCLUDED.status,
        accounting_enabled = false,
        accounting_posted_at = NULL`,
    [
      transfer.id,
      `TRF-${transfer.id}`,
      transfer.from_department_id || null,
      transfer.to_department_id || null,
      transfer.part_id,
      qty,
      unitCost,
      amount,
    ],
  );
}

async function transferJournalExists(
  db,
  reference,
  debit,
  credit,
  departmentId,
) {
  const { rows } = await db.query(
    `SELECT 1
     FROM journal_entries
     WHERE reference = $1
       AND debit_account = $2
       AND credit_account = $3
       AND COALESCE(department_id, 0) = COALESCE($4::int, 0)
       AND entry_type = 'internal_transfer'
     LIMIT 1`,
    [reference, debit, credit, departmentId || null],
  );
  return rows.length > 0;
}

async function postConfirmedTransferAccounting(client, transfer, amount) {
  await ensureJournalEntryTypes();
  const transferAmount = money(amount);
  const fromDepartmentId = transfer.from_department_id || null;
  const toDepartmentId = transfer.to_department_id || null;
  if (
    transferAmount <= 0 ||
    !fromDepartmentId ||
    !toDepartmentId ||
    Number(fromDepartmentId) === Number(toDepartmentId)
  ) {
    return false;
  }

  const reference = `TRF-${transfer.id}`;
  await client.query(
    `INSERT INTO internal_transfer_ledger
       (transfer_id, reference, from_department_id, to_department_id, part_id,
        quantity, unit_cost, amount, status, accounting_enabled,
        accounting_posted_at, confirmed_at)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'received',true,NOW(),NOW())
     ON CONFLICT (reference) DO UPDATE SET
       from_department_id = EXCLUDED.from_department_id,
       to_department_id = EXCLUDED.to_department_id,
       quantity = EXCLUDED.quantity,
       unit_cost = EXCLUDED.unit_cost,
       amount = EXCLUDED.amount,
       status = 'received',
       accounting_enabled = true,
       accounting_posted_at = COALESCE(
         internal_transfer_ledger.accounting_posted_at,
         NOW()
       ),
       confirmed_at = COALESCE(internal_transfer_ledger.confirmed_at, NOW())`,
    [
      transfer.id,
      reference,
      fromDepartmentId,
      toDepartmentId,
      transfer.part_id,
      positiveQuantity(transfer.quantity),
      money(transfer.unit_cost),
      transferAmount,
    ],
  );

  const entries = [];
  if (
    !(await transferJournalExists(
      client,
      reference,
      "Interdepartment Receivable",
      "Inventory",
      fromDepartmentId,
    ))
  ) {
    entries.push({
      date: todaySql(),
      reference,
      description: "Interdepartment receivable from confirmed stock transfer",
      debit: "Interdepartment Receivable",
      credit: "Inventory",
      amount: transferAmount,
      type: "internal_transfer",
      module: "inventory",
      departmentId: fromDepartmentId,
    });
  }
  if (
    !(await transferJournalExists(
      client,
      reference,
      "Inventory",
      "Interdepartment Payable",
      toDepartmentId,
    ))
  ) {
    entries.push({
      date: todaySql(),
      reference,
      description: "Interdepartment payable from confirmed stock transfer",
      debit: "Inventory",
      credit: "Interdepartment Payable",
      amount: transferAmount,
      type: "internal_transfer",
      module: "inventory",
      departmentId: toDepartmentId,
    });
  }

  await postJournalEntries(entries, client);
  return true;
}

app.post("/api/transfers", requireAuth, async (req, res) => {
  const { part_id, from_location_id, to_location_id, quantity, notes } =
    req.body;
  const isBatchRequest = Array.isArray(req.body.items);
  const rawItems = isBatchRequest
    ? req.body.items
    : [{ part_id, quantity }];

  if (!from_location_id || !to_location_id || !rawItems.length) {
    return res.status(400).json({
      error: "from_location_id, to_location_id, and at least one item required",
    });
  }
  if (Number(from_location_id) === Number(to_location_id)) {
    return res
      .status(400)
      .json({ error: "Source and destination must differ" });
  }

  const itemTotals = new Map();
  for (const item of rawItems) {
    if (!item?.part_id || item.quantity === undefined || item.quantity === "") {
      return res.status(400).json({
        error: "Each transfer item requires part_id and quantity",
      });
    }
    const itemPartId = Number(item.part_id);
    if (!Number.isInteger(itemPartId) || itemPartId <= 0) {
      return res.status(400).json({ error: "Invalid transfer item part_id" });
    }
    const itemQty = positiveQuantity(item.quantity);
    itemTotals.set(itemPartId, money((itemTotals.get(itemPartId) || 0) + itemQty));
  }
  const transferItems = Array.from(itemTotals.entries()).map(
    ([itemPartId, itemQty]) => ({
      part_id: itemPartId,
      quantity: itemQty,
    }),
  );

  const client = await pool.connect();
  try {
    await ensureInventoryAuditTables();
    await ensureInventoryPricingSchema(client);
    await ensureDepartmentLocationTable(client);
    await client.query("BEGIN");

    const userDepartment = req.isManagement
      ? null
      : await requireUserDepartment(client, req, { requireLocation: true });
    const { fromDepartmentId, toDepartmentId } =
      await resolveTransferDepartments(
        client,
        Number(from_location_id),
        Number(to_location_id),
      );
    if (!fromDepartmentId || !toDepartmentId) {
      throw httpError(
        409,
        "Both source and destination locations must be linked to departments before transferring stock",
      );
    }

    if (!req.isManagement) {
      const myDeptId = Number(userDepartment.id);
      if (
        Number(toDepartmentId) !== myDeptId &&
        Number(fromDepartmentId) !== myDeptId
      ) {
        throw httpError(
          403,
          "You can only request or dispatch transfers linked to your department",
        );
      }
    }

    const isSourceDepartmentAction =
      fromDepartmentId &&
      userDepartment?.id &&
      Number(fromDepartmentId) === Number(userDepartment.id);
    const autoApprove =
      req.isManagement ||
      isSourceDepartmentAction ||
      (Number(fromDepartmentId) === Number(toDepartmentId) &&
        Number(fromDepartmentId) === Number(userDepartment?.id));

    const createdTransfers = [];
    const itemNames = [];
    let totalQuantity = 0;

    for (const item of transferItems) {
      const sourceStockRes = await client.query(
        `SELECT quantity
         FROM stock_levels
         WHERE part_id = $1 AND location_id = $2
         FOR UPDATE`,
        [item.part_id, from_location_id],
      );
      const sourceQty = Number(sourceStockRes.rows[0]?.quantity || 0);

      const stockRes = await client.query(
        `SELECT quantity, part_name, cost_two_price
         FROM inventory
         WHERE id = $1
         FOR UPDATE`,
        [item.part_id],
      );
      if (!stockRes.rows.length) {
        throw httpError(404, `Part ${item.part_id} not found`);
      }

      if (sourceQty < item.quantity) {
        throw httpError(
          409,
          `Insufficient source stock for ${stockRes.rows[0].part_name}. Available: ${sourceQty}`,
        );
      }

      const transferUnitCost = money(stockRes.rows[0].cost_two_price);
      if (transferUnitCost <= 0) {
        throw httpError(
          409,
          `C.2 price is required before transferring ${stockRes.rows[0].part_name}`,
        );
      }
      const transferAmount = money(item.quantity * transferUnitCost);

      const { rows } = await client.query(
        `INSERT INTO transfers
           (part_id, from_location_id, to_location_id, quantity, status, notes,
            created_by, unit_cost, transfer_amount, from_department_id,
            to_department_id, requested_by_department_id, approved_quantity,
            approved_by, approved_at)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
         RETURNING *`,
        [
          item.part_id,
          from_location_id,
          to_location_id,
          item.quantity,
          autoApprove ? "in_transit" : "requested",
          notes || null,
          req.user?.username || "system",
          transferUnitCost,
          transferAmount,
          fromDepartmentId,
          toDepartmentId,
          userDepartment?.id || req.user?.department_id || null,
          autoApprove ? item.quantity : null,
          autoApprove ? req.user?.username || "system" : null,
          autoApprove ? new Date() : null,
        ],
      );

      const transfer = rows[0];
      if (autoApprove) {
        await deductTransferStock(
          client,
          transfer,
          item.quantity,
          req.user?.username || "system",
        );
        await postApprovedTransferLedger(client, transfer, item.quantity);
      }

      createdTransfers.push(transfer);
      itemNames.push(stockRes.rows[0].part_name);
      totalQuantity += Number(item.quantity);
    }

    await client.query("COMMIT");

    const firstTransfer = createdTransfers[0];
    const reference =
      createdTransfers.length === 1
        ? `TRF-${firstTransfer.id}`
        : `TRF-${firstTransfer.id}+${createdTransfers.length - 1}`;
    const itemSummary =
      itemNames.length <= 3
        ? itemNames.join(", ")
        : `${itemNames.slice(0, 3).join(", ")} +${itemNames.length - 3} more`;

    await logActivity({
      userId: req.user.id,
      username: req.user.username,
      fullName: req.user.full_name,
      departmentId: userDepartment?.id || req.user.department_id,
      action: autoApprove ? "CREATE_TRANSFER" : "REQUEST_TRANSFER",
      module: "inventory",
      reference,
      description: autoApprove
        ? `Approved transfer of ${createdTransfers.length} item(s), ${totalQuantity} PCS: ${itemSummary}`
        : `Requested transfer of ${createdTransfers.length} item(s), ${totalQuantity} PCS: ${itemSummary}`,
      ip: req.ip,
    });

    const fullTransfers = await Promise.all(
      createdTransfers.map((transfer) => transferFullRow(pool, transfer.id)),
    );
    res.status(201).json(isBatchRequest ? fullTransfers : fullTransfers[0]);
  } catch (err) {
    await client.query("ROLLBACK");
    console.error("transfers POST:", err);
    const status = err.status || 500;
    res
      .status(status)
      .json({ error: err.message || "Failed to create transfer" });
  } finally {
    client.release();
  }
});

app.put("/api/transfers/:id/approve", requireAuth, async (req, res) => {
  const { id } = req.params;
  const client = await pool.connect();
  try {
    await ensureInventoryAuditTables();
    await ensureInventoryPricingSchema(client);
    await client.query("BEGIN");

    const tRes = await client.query(
      `SELECT * FROM transfers WHERE id = $1 FOR UPDATE`,
      [id],
    );
    if (!tRes.rows.length) throw httpError(404, "Transfer not found");
    const t = await hydrateTransferDepartments(client, tRes.rows[0]);

    if (!req.isManagement) {
      const myDeptId = Number(req.user?.department_id);
      if (!myDeptId || Number(t.from_department_id) !== myDeptId) {
        throw httpError(
          403,
          "Only the department that holds the source stock can approve this transfer",
        );
      }
    }

    if (t.status !== "requested") {
      throw httpError(
        409,
        `Only requested transfers can be approved. Current status: ${t.status}`,
      );
    }

    const approvedQty =
      req.body?.approved_quantity === undefined ||
      req.body?.approved_quantity === null ||
      req.body?.approved_quantity === ""
        ? positiveQuantity(t.quantity)
        : positiveQuantity(req.body.approved_quantity);

    if (approvedQty > Number(t.quantity)) {
      throw httpError(
        400,
        `Approved quantity cannot exceed requested quantity (${t.quantity})`,
      );
    }

    const approvedTransfer = {
      ...t,
      quantity: approvedQty,
      transfer_amount: money(approvedQty * Number(t.unit_cost || 0)),
    };
    await deductTransferStock(
      client,
      approvedTransfer,
      approvedQty,
      req.user?.username || "system",
    );

    await client.query(
      `UPDATE transfers
       SET quantity = $1,
           approved_quantity = $1,
           transfer_amount = $2,
           status = 'in_transit',
           approved_by = $3,
           approved_at = NOW(),
           updated_at = NOW()
       WHERE id = $4`,
      [
        approvedQty,
        approvedTransfer.transfer_amount,
        req.user?.username || "system",
        id,
      ],
    );

    await postApprovedTransferLedger(client, approvedTransfer, approvedQty);

    await client.query("COMMIT");
    await logActivity({
      userId: req.user.id,
      username: req.user.username,
      fullName: req.user.full_name,
      departmentId: t.from_department_id || req.user.department_id,
      action: "APPROVE_TRANSFER",
      module: "inventory",
      reference: `TRF-${id}`,
      description: `Approved transfer TRF-${id}`,
      ip: req.ip,
    });

    res.json(await transferFullRow(pool, id));
  } catch (err) {
    await client.query("ROLLBACK");
    console.error("transfer approve:", err);
    const status = err.status || 500;
    res
      .status(status)
      .json({ error: err.message || "Failed to approve transfer" });
  } finally {
    client.release();
  }
});

app.put("/api/transfers/:id/reject", requireAuth, async (req, res) => {
  const { id } = req.params;
  const client = await pool.connect();
  try {
    await ensureInventoryPricingSchema(client);
    await client.query("BEGIN");

    const tRes = await client.query(
      `SELECT * FROM transfers WHERE id = $1 FOR UPDATE`,
      [id],
    );
    if (!tRes.rows.length) throw httpError(404, "Transfer not found");
    const t = await hydrateTransferDepartments(client, tRes.rows[0]);

    if (!req.isManagement) {
      const myDeptId = Number(req.user?.department_id);
      if (!myDeptId || Number(t.from_department_id) !== myDeptId) {
        throw httpError(
          403,
          "Only the department that holds the source stock can reject this transfer",
        );
      }
    }

    if (t.status !== "requested") {
      throw httpError(
        409,
        `Only requested transfers can be rejected. Current status: ${t.status}`,
      );
    }

    await client.query(
      `UPDATE transfers
       SET status = 'rejected',
           rejected_by = $1,
           rejected_at = NOW(),
           updated_at = NOW()
       WHERE id = $2`,
      [req.user?.username || "system", id],
    );

    await client.query("COMMIT");
    await logActivity({
      userId: req.user.id,
      username: req.user.username,
      fullName: req.user.full_name,
      departmentId: t.from_department_id || req.user.department_id,
      action: "REJECT_TRANSFER",
      module: "inventory",
      reference: `TRF-${id}`,
      description: `Rejected transfer TRF-${id}`,
      ip: req.ip,
    });

    res.json(await transferFullRow(pool, id));
  } catch (err) {
    await client.query("ROLLBACK");
    console.error("transfer reject:", err);
    const status = err.status || 500;
    res
      .status(status)
      .json({ error: err.message || "Failed to reject transfer" });
  } finally {
    client.release();
  }
});

app.put("/api/transfers/:id/confirm", requireAuth, async (req, res) => {
  const { id } = req.params;
  const client = await pool.connect();
  try {
    await ensureInventoryAuditTables();
    await ensureInventoryPricingSchema(pool);
    await client.query("BEGIN");

    const tRes = await client.query(
      `SELECT * FROM transfers WHERE id = $1 FOR UPDATE`,
      [id],
    );
    if (!tRes.rows.length) {
      await client.query("ROLLBACK");
      return res.status(404).json({ error: "Transfer not found" });
    }
    const t = await hydrateTransferDepartments(client, tRes.rows[0]);
    if (!req.isManagement) {
      const myDeptId = Number(req.user?.department_id);
      if (!myDeptId || Number(t.to_department_id) !== myDeptId) {
        throw httpError(
          403,
          "Only the department receiving the goods can confirm receipt",
        );
      }
    }

    if (t.status !== "in_transit") {
      await client.query("ROLLBACK");
      return res.status(409).json({
        error: `Cannot confirm a transfer with status: ${t.status}`,
      });
    }

    // Credit global inventory
    await client.query(
      `UPDATE inventory SET quantity = quantity + $1 WHERE id = $2`,
      [t.quantity, t.part_id],
    );

    // Credit destination in stock_levels
    await client.query(
      `INSERT INTO stock_levels (part_id, location_id, quantity)
       VALUES ($1, $2, $3)
       ON CONFLICT (part_id, location_id)
       DO UPDATE SET
         quantity   = stock_levels.quantity + $3,
         updated_at = NOW()`,
      [t.part_id, t.to_location_id, t.quantity],
    );

    // Mark received
    await client.query(
      `UPDATE transfers
       SET status       = 'received',
           confirmed_by = $1,
           confirmed_at = NOW(),
           updated_at   = NOW()
       WHERE id = $2`,
      [req.user?.username || "system", id],
    );

    // Log Transfer In at destination
    await client.query(
      `INSERT INTO stock_movements
         (part_id, location_id, change_qty, reason, reference, performed_by)
       VALUES ($1, $2, $3, 'Transfer In', $4, $5)`,
      [
        t.part_id,
        t.to_location_id,
        t.quantity,
        `TRF-${id}`,
        req.user?.username || "system",
      ],
    );

    const transferAmount = money(
      t.transfer_amount || Number(t.quantity) * Number(t.unit_cost || 0),
    );
    const accountingEnabled = await internalTransferAccountingEnabled(client);
    await client.query(
      `UPDATE internal_transfer_ledger
       SET status = 'received',
           confirmed_at = NOW(),
           accounting_enabled = accounting_enabled AND $2::boolean
       WHERE reference = $1`,
      [`TRF-${id}`, accountingEnabled],
    );
    if (
      accountingEnabled &&
      transferAmount > 0 &&
      Number(t.from_department_id) !== Number(t.to_department_id)
    ) {
      await postConfirmedTransferAccounting(client, t, transferAmount);
    }

    await client.query("COMMIT");

    await logActivity({
      userId: req.user.id,
      username: req.user.username,
      fullName: req.user.full_name,
      action: "CONFIRM_TRANSFER",
      module: "inventory",
      reference: `TRF-${id}`,
      description: `Confirmed receipt of transfer TRF-${id}`,
      ip: req.ip,
    });

    res.json({ success: true });
  } catch (err) {
    await client.query("ROLLBACK");
    console.error("transfer confirm:", err);
    const status = err.status || 500;
    res
      .status(status)
      .json({ error: err.message || "Failed to confirm transfer" });
  } finally {
    client.release();
  }
});

app.put("/api/transfers/:id/cancel", requireAuth, async (req, res) => {
  const { id } = req.params;
  const client = await pool.connect();
  try {
    await ensureInventoryAuditTables();
    await ensureInventoryPricingSchema(client);
    await client.query("BEGIN");

    const tRes = await client.query(
      `SELECT * FROM transfers WHERE id = $1 FOR UPDATE`,
      [id],
    );
    if (!tRes.rows.length) throw httpError(404, "Transfer not found");
    const t = await hydrateTransferDepartments(client, tRes.rows[0]);

    if (!req.isManagement) {
      const myDeptId = Number(req.user?.department_id);
      const canCancelRequested =
        t.status === "requested" &&
        (Number(t.requested_by_department_id) === myDeptId ||
          Number(t.to_department_id) === myDeptId ||
          Number(t.from_department_id) === myDeptId);
      const canCancelDispatched =
        t.status === "in_transit" &&
        (Number(t.from_department_id) === myDeptId ||
          Number(t.to_department_id) === myDeptId);
      if (!canCancelRequested && !canCancelDispatched) {
        throw httpError(403, "Transfer belongs to another department");
      }
    }

    if (!["requested", "pending", "in_transit"].includes(t.status)) {
      throw httpError(409, `Cannot cancel a ${t.status} transfer`);
    }

    if (t.status === "in_transit" || t.status === "pending") {
      await client.query(
        `UPDATE inventory SET quantity = quantity + $1 WHERE id = $2`,
        [t.quantity, t.part_id],
      );

      await client.query(
        `INSERT INTO stock_levels (part_id, location_id, quantity)
         VALUES ($1, $2, $3)
         ON CONFLICT (part_id, location_id)
         DO UPDATE SET
           quantity   = stock_levels.quantity + $3,
           updated_at = NOW()`,
        [t.part_id, t.from_location_id, t.quantity],
      );

      await client.query(
        `INSERT INTO stock_movements
           (part_id, location_id, change_qty, reason, reference, performed_by)
         VALUES ($1, $2, $3, 'Adjustment', $4, $5)`,
        [
          t.part_id,
          t.from_location_id,
          t.quantity,
          `TRF-${id}-CANCEL`,
          req.user?.username || "system",
        ],
      );

      await client.query(
        `UPDATE internal_transfer_ledger
         SET status = 'cancelled'
         WHERE reference = $1`,
        [`TRF-${id}`],
      );
    }

    await client.query(
      `UPDATE transfers
       SET status = 'cancelled',
           updated_at = NOW()
       WHERE id = $1`,
      [id],
    );

    await client.query("COMMIT");
    res.json(await transferFullRow(pool, id));
  } catch (err) {
    await client.query("ROLLBACK");
    console.error("transfer cancel:", err);
    const status = err.status || 500;
    res
      .status(status)
      .json({ error: err.message || "Failed to cancel transfer" });
  } finally {
    client.release();
  }
});

// ================================================================
// PURCHASE ORDERS ROUTES
// ================================================================

async function generatePONumber(client) {
  const year = new Date().getFullYear();
  const res = await client.query(
    `SELECT COUNT(*) FROM purchase_orders
     WHERE EXTRACT(YEAR FROM created_at) = $1`,
    [year],
  );
  const seq = String(Number(res.rows[0].count) + 1).padStart(3, "0");
  return `PO-${year}-${seq}`;
}

app.get("/api/purchase-orders", requireAuth, async (req, res) => {
  try {
    const { rows } = await pool.query(`
      SELECT
        po.id,
        po.po_number,
        po.supplier,
        l.name AS target_location,
        po.target_location_id,
        po.status,
        po.total_items,
        po.received_items,
        po.expected_date,
        po.notes,
        po.created_by,
        po.created_at,
        po.updated_at
      FROM purchase_orders po
      JOIN locations l ON l.id = po.target_location_id
      ORDER BY po.created_at DESC
      LIMIT 200
    `);
    res.json(rows);
  } catch (err) {
    console.error("PO GET:", err);
    res.status(500).json({ error: "Failed to fetch purchase orders" });
  }
});

app.post("/api/purchase-orders", requireAuth, async (req, res) => {
  const { supplier, target_location_id, total_items, expected_date, notes } =
    req.body;

  if (!supplier || !target_location_id || !total_items) {
    return res.status(400).json({
      error: "supplier, target_location_id, total_items required",
    });
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const po_number = await generatePONumber(client);

    const { rows } = await client.query(
      `INSERT INTO purchase_orders
         (po_number, supplier, target_location_id,
          total_items, expected_date, notes, created_by, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, 'ordered')
       RETURNING id, po_number`,
      [
        po_number,
        supplier.trim(),
        Number(target_location_id),
        Number(total_items),
        expected_date || null,
        notes || null,
        req.user?.username || "system",
      ],
    );

    await client.query("COMMIT");

    await logActivity({
      userId: req.user.id,
      username: req.user.username,
      fullName: req.user.full_name,
      action: "CREATE_PO",
      module: "inventory",
      reference: rows[0].po_number,
      description: `Created PO ${rows[0].po_number} from ${supplier}`,
      ip: req.ip,
    });

    res.status(201).json(rows[0]);
  } catch (err) {
    await client.query("ROLLBACK");
    console.error("PO POST:", err);
    res.status(500).json({ error: "Failed to create purchase order" });
  } finally {
    client.release();
  }
});

app.put("/api/purchase-orders/:id/cancel", requireAuth, async (req, res) => {
  try {
    const { rows } = await pool.query(
      `UPDATE purchase_orders
       SET status     = 'cancelled',
           updated_at = NOW()
       WHERE id = $1
         AND status NOT IN ('received', 'cancelled')
       RETURNING id, po_number`,
      [req.params.id],
    );
    if (!rows.length) {
      return res
        .status(409)
        .json({ error: "Cannot cancel this purchase order" });
    }
    await logActivity({
      userId: req.user.id,
      username: req.user.username,
      fullName: req.user.full_name,
      action: "CANCEL_PO",
      module: "inventory",
      reference: rows[0].po_number,
      description: `Cancelled PO ${rows[0].po_number}`,
      ip: req.ip,
    });
    res.json({ success: true });
  } catch (err) {
    console.error("PO cancel:", err);
    res.status(500).json({ error: "Failed to cancel purchase order" });
  }
});

// ================================================================
// STOCK LEVELS ROUTES
// ================================================================

app.get("/api/stock-levels", requireAuth, async (req, res) => {
  const { location_id, search, limit = 500 } = req.query;
  const conditions = [];
  const params = [];

  try {
    const scopedIds = req.isManagement
      ? null
      : await scopedLocationIds(pool, req);
    let effectiveLocationId = location_id ? Number(location_id) : null;
    if (!req.isManagement && effectiveLocationId) {
      if (!scopedIds?.includes(effectiveLocationId)) {
        throw httpError(403, "Source location belongs to another department");
      }
    }
    if (!req.isManagement && !effectiveLocationId) {
      effectiveLocationId = null;
    }

    if (effectiveLocationId) {
      params.push(effectiveLocationId);
      conditions.push(`sl.location_id = $${params.length}`);
    } else if (scopedIds?.length) {
      params.push(scopedIds);
      conditions.push(`sl.location_id = ANY($${params.length}::int[])`);
    }
    addStockSearchCondition(conditions, params, "i", search);
    conditions.push("COALESCE(sl.quantity, 0) > 0");

    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    params.push(Math.min(Number(limit) || 500, 2000));
    const { rows } = await pool.query(
      `SELECT
         sl.part_id,
         i.part_name,
         i.serial_no,
         i.part_number,
         i.item_group,
         i.brand,
         i.unit,
         sl.location_id,
         l.name AS location_name,
         sl.quantity,
         sl.min_reorder_level,
         i.cost_price,
         i.selling_price
       FROM stock_levels sl
       JOIN inventory i ON i.id = sl.part_id
       LEFT JOIN locations l ON l.id = sl.location_id
       ${where}
       ORDER BY i.part_name ASC
       LIMIT $${params.length}`,
      params,
    );
    res.json(rows);
  } catch (err) {
    console.error("stock-levels GET:", err);
    const status = err.status || 500;
    res
      .status(status)
      .json({ error: err.message || "Failed to fetch stock levels" });
  }
});

// ================================================================
// STOCK MOVEMENTS ROUTES
// ================================================================

app.get("/api/stock-movements/item/:part_id", requireAuth, async (req, res) => {
  const partId = Number(req.params.part_id);
  const limit = Math.min(Number(req.query.limit) || 200, 500);
  if (!Number.isInteger(partId) || partId <= 0) {
    return res.status(400).json({ error: "Invalid part_id" });
  }

  try {
    await ensureInventoryAuditTables();
    const scopedIds = await scopedLocationIds(pool, req);
    const movementValues = scopedIds?.length
      ? [partId, limit, scopedIds]
      : [partId, limit];
    const movementsRes = await pool.query(
      `SELECT
         sm.id,
         inv.part_name,
         l.name AS location,
         sm.location_id,
         sm.change_qty AS change,
         sm.reason,
         sm.reference,
         sm.performed_by,
         sm.performed_at
       FROM stock_movements sm
       JOIN inventory inv ON inv.id = sm.part_id
       LEFT JOIN locations l ON l.id = sm.location_id
       WHERE sm.part_id = $1
         ${scopedIds?.length ? "AND sm.location_id = ANY($3::int[])" : ""}
       ORDER BY sm.performed_at ASC, sm.id ASC
       LIMIT $2`,
      movementValues,
    );

    let running = 0;
    let totalIn = 0;
    let totalOut = 0;
    const movements = movementsRes.rows.map((row) => {
      const change = Number(row.change || 0);
      running += change;
      if (change > 0) totalIn += change;
      if (change < 0) totalOut += Math.abs(change);
      return { ...row, change, running_balance: running };
    });

    const balancesRes = await pool.query(
      `SELECT
         sl.location_id,
         l.name AS location_name,
         l.type AS location_type,
         sl.quantity
       FROM stock_levels sl
       LEFT JOIN locations l ON l.id = sl.location_id
       WHERE sl.part_id = $1
         ${scopedIds?.length ? "AND sl.location_id = ANY($2::int[])" : ""}
       ORDER BY l.name ASC`,
      scopedIds?.length ? [partId, scopedIds] : [partId],
    );

    res.json({
      movements: movements.reverse(),
      balances: balancesRes.rows,
      total_in: totalIn,
      total_out: totalOut,
    });
  } catch (err) {
    console.error("stock-movements item GET:", err);
    const status = err.status || 500;
    res
      .status(status)
      .json({ error: err.message || "Failed to fetch item movements" });
  }
});

app.get("/api/stock-movements", requireAuth, async (req, res) => {
  const { limit = 150, part_id, location_id } = req.query;
  const conditions = [];
  const params = [];

  if (part_id) {
    params.push(part_id);
    conditions.push(`sm.part_id = $${params.length}`);
  }

  try {
    const scopedIds = req.isManagement
      ? null
      : await scopedLocationIds(pool, req);
    const effectiveLocationId = req.isManagement ? location_id : null;
    if (effectiveLocationId) {
      params.push(effectiveLocationId);
      conditions.push(`sm.location_id = $${params.length}`);
    } else if (scopedIds?.length) {
      params.push(scopedIds);
      conditions.push(`sm.location_id = ANY($${params.length}::int[])`);
    }

    const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
    params.push(Math.min(Number(limit), 500));

    await ensureInventoryAuditTables();
    const { rows } = await pool.query(
      `SELECT
         sm.id,
         inv.part_name,
         l.name        AS location,
         sm.location_id,
         sm.change_qty AS change,
         sm.reason,
         sm.reference,
         sm.performed_by,
         sm.performed_at
       FROM stock_movements sm
       JOIN inventory inv ON inv.id = sm.part_id
       LEFT JOIN locations l ON l.id = sm.location_id
       ${where}
       ORDER BY sm.performed_at DESC, sm.id DESC
       LIMIT $${params.length}`,
      params,
    );
    res.json(rows);
  } catch (err) {
    console.error("stock-movements GET:", err);
    const status = err.status || 500;
    res
      .status(status)
      .json({ error: err.message || "Failed to fetch stock movements" });
  }
});

app.post("/api/stock-movements", requireAuth, async (req, res) => {
  const { part_id, location_id, change_qty, reason, reference } = req.body;

  if (!part_id || change_qty === undefined || !reason) {
    return res.status(400).json({
      error: "part_id, change_qty, reason required",
    });
  }
  const changeQty = Number(change_qty);
  if (!Number.isFinite(changeQty) || changeQty === 0) {
    return res.status(400).json({ error: "change_qty must be non-zero" });
  }

  const client = await pool.connect();
  try {
    await ensureInventoryAuditTables();
    await client.query("BEGIN");
    const department = req.isManagement
      ? null
      : await requireUserDepartment(client, req, {
          requireLocation: true,
          allowedTypes: ["store"],
        });
    const requestedLocationId = location_id ? Number(location_id) : null;
    const effectiveLocationId = department
      ? requestedLocationId || Number(department.location_id)
      : requestedLocationId;
    if (!effectiveLocationId) {
      throw httpError(400, "location_id is required");
    }
    if (department && !department.location_ids.includes(effectiveLocationId)) {
      throw httpError(
        403,
        "Store department can only adjust managed locations",
      );
    }

    if (changeQty < 0) {
      const inventoryRes = await client.query(
        `SELECT quantity FROM inventory WHERE id = $1 FOR UPDATE`,
        [part_id],
      );
      if (!inventoryRes.rows.length) throw httpError(404, "Part not found");
      const stockRes = await client.query(
        `SELECT quantity
         FROM stock_levels
         WHERE part_id = $1 AND location_id = $2
         FOR UPDATE`,
        [part_id, effectiveLocationId],
      );
      const locationQty = Number(stockRes.rows[0]?.quantity || 0);
      const globalQty = Number(inventoryRes.rows[0].quantity || 0);
      const needed = Math.abs(changeQty);
      if (globalQty < needed || locationQty < needed) {
        throw httpError(
          409,
          `Insufficient stock. Location: ${locationQty}, total: ${globalQty}`,
        );
      }
    }

    await client.query(
      `INSERT INTO stock_levels (part_id, location_id, quantity)
       VALUES ($1, $2, $3)
       ON CONFLICT (part_id, location_id)
       DO UPDATE SET
         quantity   = stock_levels.quantity + $3,
         updated_at = NOW()`,
      [part_id, effectiveLocationId, changeQty],
    );

    await client.query(
      `UPDATE inventory
       SET quantity = quantity + $1
       WHERE id = $2`,
      [changeQty, part_id],
    );

    const { rows } = await client.query(
      `INSERT INTO stock_movements
         (part_id, location_id, change_qty, reason, reference, performed_by)
       VALUES ($1, $2, $3, $4, $5, $6)
       RETURNING id`,
      [
        part_id,
        effectiveLocationId,
        changeQty,
        reason,
        reference || null,
        req.user?.username || "system",
      ],
    );

    await client.query("COMMIT");
    res.status(201).json({ id: rows[0].id });
  } catch (err) {
    await client.query("ROLLBACK");
    console.error("adjustment POST:", err);
    const status = err.status || 500;
    res
      .status(status)
      .json({ error: err.message || "Failed to save adjustment" });
  } finally {
    client.release();
  }
});

// ================================================================
// INVENTORY: ADD NEW PART
// ================================================================

app.post("/api/inventory", requireAuth, async (req, res) => {
  const {
    serial_no,
    part_name,
    item_group,
    part_number,
    brand,
    unit = "pcs",
    cost_price,
    cost_two_price,
    selling_price,
    quantity = 0,
    location_id,
    min_reorder = 5,
  } = req.body;

  if (
    !part_name?.trim() ||
    cost_price === undefined ||
    cost_two_price === undefined ||
    selling_price === undefined
  ) {
    return res.status(400).json({
      error: "description, c1 price, c2 price, and selling price are required",
    });
  }
  if (
    Number(cost_price) < 0 ||
    Number(cost_two_price) < 0 ||
    Number(selling_price) < 0
  ) {
    return res.status(400).json({ error: "Prices cannot be negative" });
  }

  const client = await pool.connect();
  try {
    await ensureInventoryPricingSchema(client);
    await client.query("BEGIN");
    const department = req.isManagement
      ? null
      : await requireUserDepartment(client, req, {
          requireLocation: true,
          allowedTypes: ["store"],
        });
    const requestedLocationId = location_id ? Number(location_id) : null;
    const effectiveLocationId = department
      ? requestedLocationId || Number(department.location_id)
      : requestedLocationId;
    if (department && !department.location_ids.includes(effectiveLocationId)) {
      throw httpError(
        403,
        "Store department can only add stock to managed locations",
      );
    }

    const { rows } = await client.query(
      `INSERT INTO inventory
         (serial_no, part_name, item_group, part_number, brand, unit,
          cost_price, cost_two_price, selling_price, quantity)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       RETURNING id, part_name`,
      [
        serial_no?.trim() || null,
        part_name.trim().toUpperCase(),
        item_group?.trim() || null,
        part_number?.trim() || null,
        brand?.trim() || null,
        unit?.trim() || "pcs",
        Number(cost_price),
        Number(cost_two_price),
        Number(selling_price),
        Number(quantity),
      ],
    );

    const part_id = rows[0].id;

    // Seed stock_levels if a location was given
    if (effectiveLocationId && Number(quantity) > 0) {
      await client.query(
        `INSERT INTO stock_levels
           (part_id, location_id, quantity, min_reorder_level)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (part_id, location_id)
         DO UPDATE SET
           quantity   = EXCLUDED.quantity,
           updated_at = NOW()`,
        [part_id, effectiveLocationId, Number(quantity), Number(min_reorder)],
      );

      await client.query(
        `INSERT INTO stock_movements
           (part_id, location_id, change_qty, reason, reference, performed_by)
         VALUES ($1, $2, $3, 'Opening Stock', 'INITIAL', $4)`,
        [
          part_id,
          effectiveLocationId,
          Number(quantity),
          req.user?.username || "system",
        ],
      );
    }

    await client.query("COMMIT");

    await logActivity({
      userId: req.user.id,
      username: req.user.username,
      fullName: req.user.full_name,
      action: "ADD_PART",
      module: "inventory",
      reference: `INV-${part_id}`,
      description: `Added new part: ${rows[0].part_name}`,
      ip: req.ip,
    });

    res.status(201).json({ id: part_id, part_name: rows[0].part_name });
  } catch (err) {
    await client.query("ROLLBACK");
    console.error("inventory POST:", err);
    if (err.code === "23505") {
      return res
        .status(409)
        .json({ error: "A part with this name already exists" });
    }
    res.status(500).json({ error: "Failed to create part" });
  } finally {
    client.release();
  }
});

// ================================================================
// INVENTORY ROUTES (UPDATED — location-aware)
// ================================================================

// GET /api/inventory?location_id=X&search=Y&page=1
//   No location_id → returns all items with total quantities
//   With location_id → returns items with quantities at that location
function normalizeStockSearch(raw) {
  const value = String(raw || "").trim();
  if (!value || value === "*" || value === "%") return null;

  const wildcardPattern = value
    .replace(/\*/g, "%")
    .replace(/\s+/g, "%")
    .replace(/[-_]+/g, "%")
    .replace(/%+/g, "%");

  return wildcardPattern.startsWith("%") || wildcardPattern.endsWith("%")
    ? wildcardPattern
    : `%${wildcardPattern}%`;
}

function addStockSearchCondition(sqlParts, params, alias, rawSearch) {
  const value = String(rawSearch || "").trim();
  if (!value || value === "*" || value === "%") return;

  const tokens = value
    .split(/\s+/)
    .map((token) => token.trim())
    .filter(Boolean)
    .slice(0, 8);

  tokens.forEach((token) => {
    const pattern = normalizeStockSearch(token);
    if (!pattern) return;

    params.push(pattern);
    const patternParam = params.length;

    const compactValue = token.replace(/[^a-zA-Z0-9]+/g, "");
    const compactCondition = compactValue
      ? (() => {
          params.push(`%${compactValue}%`);
          const compactParam = params.length;
          return `
            OR regexp_replace(COALESCE(${alias}.part_name,''), '[^[:alnum:]]+', '', 'g') ILIKE $${compactParam}
            OR regexp_replace(COALESCE(${alias}.serial_no,''), '[^[:alnum:]]+', '', 'g') ILIKE $${compactParam}
            OR regexp_replace(COALESCE(${alias}.part_number,''), '[^[:alnum:]]+', '', 'g') ILIKE $${compactParam}
            OR regexp_replace(COALESCE(${alias}.brand,''), '[^[:alnum:]]+', '', 'g') ILIKE $${compactParam}
            OR regexp_replace(COALESCE(${alias}.item_group,''), '[^[:alnum:]]+', '', 'g') ILIKE $${compactParam}
          `;
        })()
      : "";

    sqlParts.push(`
      (
        ${alias}.part_name ILIKE $${patternParam}
        OR COALESCE(${alias}.serial_no, '') ILIKE $${patternParam}
        OR COALESCE(${alias}.part_number, '') ILIKE $${patternParam}
        OR COALESCE(${alias}.brand, '') ILIKE $${patternParam}
        OR COALESCE(${alias}.item_group, '') ILIKE $${patternParam}
        OR COALESCE(${alias}.unit, '') ILIKE $${patternParam}
        OR ${alias}.id::text ILIKE $${patternParam}
        ${compactCondition}
      )
    `);
  });
}

let legacyInventoryStockBackfillReady = false;

async function backfillLegacyInventoryStock() {
  if (legacyInventoryStockBackfillReady) return;

  await pool.query(`
    WITH fallback_location AS (
      SELECT l.id
      FROM locations l
      WHERE l.is_active = true
      ORDER BY
        CASE
          WHEN l.type = 'store' THEN 0
          WHEN l.type = 'warehouse' THEN 1
          WHEN l.type = 'shop' THEN 2
          ELSE 3
        END,
        l.name ASC
      LIMIT 1
    ),
    legacy_stock AS (
      SELECT i.id AS part_id,
             fallback_location.id AS location_id,
             COALESCE(i.quantity, 0) AS quantity
      FROM inventory i
      CROSS JOIN fallback_location
      WHERE COALESCE(i.quantity, 0) > 0
        AND NOT EXISTS (
          SELECT 1
          FROM stock_levels sl
          WHERE sl.part_id = i.id
            AND COALESCE(sl.quantity, 0) > 0
        )
    )
    INSERT INTO stock_levels (part_id, location_id, quantity, min_reorder_level)
    SELECT part_id, location_id, quantity, 5
    FROM legacy_stock
    ON CONFLICT (part_id, location_id)
    DO UPDATE SET
      quantity = stock_levels.quantity + EXCLUDED.quantity,
      updated_at = NOW()
  `);

  legacyInventoryStockBackfillReady = true;
}

app.get("/api/inventory", requireAuth, async (req, res) => {
  try {
    await ensureInventoryPricingSchema(pool);
    await backfillLegacyInventoryStock();

    const { search, page = 1, location_id } = req.query;
    const limit = 200;
    const offset = (page - 1) * limit;
    const scopedIds = req.isManagement
      ? null
      : await scopedLocationIds(pool, req);
    const effectiveLocationId = req.isManagement ? location_id : null;
    const department = req.user?.department_id
      ? await getDepartmentContext(pool, req.user.department_id)
      : null;
    const includeCostOne = req.isManagement || department?.type === "store";

    if (effectiveLocationId) {
      // ── Specific location view ──
      let q = `
        SELECT ${inventorySelectFields({ includeCostOne })},
               COALESCE(sl.quantity, 0) AS quantity,
               COALESCE(sl.min_reorder_level, 5) AS min_reorder_level,
               json_build_array(
                 json_build_object(
                   'location_id', l.id,
                   'location_name', COALESCE(l.name, 'Assigned location'),
                   'location_type', COALESCE(l.type, 'shop'),
                   'quantity', COALESCE(sl.quantity, 0),
                   'min_reorder_level', COALESCE(sl.min_reorder_level, 5)
                 )
               ) AS locations
        FROM inventory i
        LEFT JOIN stock_levels sl
          ON sl.part_id = i.id AND sl.location_id = $1
        LEFT JOIN locations l ON l.id = $1
      `;
      const vals = [effectiveLocationId];
      const searchConditions = [];
      addStockSearchCondition(searchConditions, vals, "i", search);
      if (searchConditions.length)
        q += ` WHERE ${searchConditions.join(" AND ")}`;
      q += ` ORDER BY i.part_name ASC LIMIT ${limit} OFFSET ${offset}`;
      const r = await pool.query(q, vals);
      return res.json(r.rows);
    }

    // ── All locations view ──
    if (scopedIds?.length) {
      let q = `
        SELECT ${inventorySelectFields({ includeCostOne })},
               COALESCE(SUM(sl.quantity), 0) AS quantity,
               COALESCE(SUM(sl.quantity), 0) AS total_quantity,
               COALESCE(
                 json_agg(
                   json_build_object(
                     'location_id', l.id,
                     'location_name', l.name,
                     'location_type', l.type,
                     'quantity', COALESCE(sl.quantity, 0),
                     'min_reorder_level', COALESCE(sl.min_reorder_level, 5)
                   )
                   ORDER BY l.type, l.name
                 ) FILTER (WHERE l.id IS NOT NULL AND COALESCE(sl.quantity, 0) > 0),
                 '[]'::json
               ) AS locations
        FROM inventory i
        LEFT JOIN stock_levels sl
          ON sl.part_id = i.id AND sl.location_id = ANY($1::int[])
        LEFT JOIN locations l ON l.id = sl.location_id
      `;
      const vals = [scopedIds];
      const searchConditions = [];
      addStockSearchCondition(searchConditions, vals, "i", search);
      if (searchConditions.length)
        q += ` WHERE ${searchConditions.join(" AND ")}`;
      q += ` GROUP BY i.id ORDER BY i.part_name ASC LIMIT ${limit} OFFSET ${offset}`;
      const r = await pool.query(q, vals);
      return res.json(r.rows);
    }

    let q = `
      SELECT ${inventorySelectFields({ includeCostOne })},
             COALESCE(SUM(sl.quantity), i.quantity, 0) AS quantity,
             COALESCE(SUM(sl.quantity), i.quantity, 0) AS total_quantity,
             CASE
               WHEN COUNT(sl.location_id) = 0 AND COALESCE(i.quantity, 0) > 0 THEN
                 json_build_array(
                   json_build_object(
                     'location_id', NULL,
                     'location_name', 'Admin Department',
                     'location_type', 'management',
                     'quantity', COALESCE(i.quantity, 0),
                     'min_reorder_level', 5
                   )
                 )
               ELSE
                 COALESCE(
                   json_agg(
                     json_build_object(
                       'location_id', l.id,
                       'location_name', l.name,
                       'location_type', l.type,
                       'quantity', COALESCE(sl.quantity, 0),
                       'min_reorder_level', COALESCE(sl.min_reorder_level, 5)
                     )
                     ORDER BY l.type, l.name
                   ) FILTER (WHERE l.id IS NOT NULL AND COALESCE(sl.quantity, 0) > 0),
                   '[]'::json
                 )
             END AS locations
      FROM inventory i
      LEFT JOIN stock_levels sl ON sl.part_id = i.id
      LEFT JOIN locations l ON l.id = sl.location_id
    `;
    const vals = [];
    const searchConditions = [];
    addStockSearchCondition(searchConditions, vals, "i", search);
    if (searchConditions.length)
      q += ` WHERE ${searchConditions.join(" AND ")}`;
    q += ` GROUP BY i.id ORDER BY i.part_name ASC LIMIT ${limit} OFFSET ${offset}`;
    const r = await pool.query(q, vals);
    res.json(r.rows);
  } catch (err) {
    console.error("inventory GET:", err);
    const status = err.status || 500;
    res.status(status).json({ error: err.message });
  }
});

// ================================================================
// MOVEMENT TRANSACTION FEED (document-level)
// ================================================================
// GET /api/movement-transactions?type=all|purchase|sale|transfer|adjustment&search=&limit=200
// Returns grouped "documents" with their item lines + user
app.get("/api/movement-transactions", requireAuth, async (req, res) => {
  const { type = "all", search = "", limit = 200 } = req.query;

  // helper: safe limit
  const lim = Math.min(Number(limit) || 200, 500);
  const qSearch = String(search || "").trim();

  try {
    const scopedIds = await scopedLocationIds(pool, req);
    const values = scopedIds?.length
      ? [qSearch, `%${qSearch}%`, scopedIds, lim]
      : [qSearch, `%${qSearch}%`, lim];
    // 1) Pull movement lines + enrich with location + part + user
    // Note: adjust joins if performed_by is text vs integer in your DB.
    // In your latest migrations you moved performed_by to VARCHAR(username),
    // so we treat performed_by as text (no join to users needed).
    const linesRes = await pool.query(
      `
      SELECT
        sm.id,
        sm.part_id,
        inv.part_name,
        inv.part_number,
        sm.location_id,
        l.name AS location_name,
        sm.change_qty,
        sm.reason,
        sm.reference,
        sm.performed_by,
        sm.performed_at
      FROM stock_movements sm
      JOIN inventory inv ON inv.id = sm.part_id
      LEFT JOIN locations l ON l.id = sm.location_id
      WHERE
        ($1::text = '' OR
          inv.part_name ILIKE $2 OR
          COALESCE(inv.part_number,'') ILIKE $2 OR
          COALESCE(inv.serial_no,'') ILIKE $2 OR
          sm.reference ILIKE $2 OR
          sm.reason ILIKE $2 OR
          COALESCE(l.name,'') ILIKE $2 OR
          COALESCE(sm.performed_by,'') ILIKE $2
        )
        ${scopedIds?.length ? "AND sm.location_id = ANY($3::int[])" : ""}
      ORDER BY sm.performed_at DESC, sm.id DESC
      LIMIT $${values.length}
      `,
      values,
    );

    const lines = linesRes.rows;

    // 2) Filter by "type" at server side (mapping reasons)
    const typeMatches = (reason) => {
      if (type === "all") return true;
      if (type === "purchase")
        return ["Purchase", "PO Receipt"].includes(reason);
      if (type === "sale")
        return ["Sale", "Return", "Cash Return", "Credit Return"].includes(
          reason,
        );
      if (type === "transfer")
        return ["Transfer In", "Transfer Out"].includes(reason);
      if (type === "adjustment")
        return [
          "Adjustment",
          "Damage",
          "Opening Stock",
          "Write-Off",
          "Return",
        ].includes(reason);
      return true;
    };

    const filtered = lines.filter((l) => typeMatches(l.reason));

    // 3) Group into documents by reference (and reason bucket)
    // A "transaction" is basically: reference + performed_at day + performer (optional)
    // Most important: reference. If reference is null, fallback to "NOREF-<id>".
    const groups = new Map();

    for (const ln of filtered) {
      const ref = ln.reference || `NOREF-${ln.id}`;
      const key = ref; // you can enrich key if needed
      if (!groups.has(key)) {
        groups.set(key, {
          reference: ref,
          performed_at: ln.performed_at,
          performed_by: ln.performed_by || "—",
          // classify doc type using the most common reason in group
          doc_type: "movement",
          locations: new Set(),
          reasons: new Set(),
          lines: [],
        });
      }
      const g = groups.get(key);
      g.lines.push({
        id: ln.id,
        part_id: ln.part_id,
        part_name: ln.part_name,
        part_number: ln.part_number,
        location_id: ln.location_id,
        location_name: ln.location_name,
        change_qty: Number(ln.change_qty),
        reason: ln.reason,
      });
      g.locations.add(ln.location_name || "—");
      g.reasons.add(ln.reason);

      // keep most recent time as header time
      if (
        new Date(ln.performed_at).getTime() > new Date(g.performed_at).getTime()
      ) {
        g.performed_at = ln.performed_at;
      }
    }

    // 4) Decide doc_type from reference prefix
    const classifyDoc = (ref) => {
      if (ref.startsWith("PUR-")) return "purchase";
      if (ref.startsWith("PO-")) return "po_receipt";
      if (ref.startsWith("TRF-")) return "transfer";
      if (ref.startsWith("CSH-")) return "cash_sale";
      if (ref.startsWith("CSR-")) return "cash_return";
      if (ref.startsWith("CRD-")) return "credit_invoice";
      if (ref.startsWith("CRN-")) return "credit_return";
      if (ref.startsWith("RCP-")) return "receipt";
      return "movement";
    };

    const result = Array.from(groups.values())
      .map((g) => {
        // totals
        const total_in = g.lines
          .filter((x) => x.change_qty > 0)
          .reduce((s, x) => s + x.change_qty, 0);
        const total_out = g.lines
          .filter((x) => x.change_qty < 0)
          .reduce((s, x) => s + Math.abs(x.change_qty), 0);

        // determine dominant reason
        const reasons = Array.from(g.reasons);
        const doc_type = classifyDoc(g.reference);

        return {
          reference: g.reference,
          doc_type,
          performed_at: g.performed_at,
          performed_by: g.performed_by,
          reasons,
          locations: Array.from(g.locations),
          total_in,
          total_out,
          lines: g.lines,
        };
      })
      .sort(
        (a, b) =>
          new Date(b.performed_at).getTime() -
          new Date(a.performed_at).getTime(),
      );

    res.json(result);
  } catch (err) {
    console.error("movement-transactions GET:", err);
    res.status(500).json({ error: "Failed to fetch movement transactions" });
  }
});

// ================================================================
// NOTIFICATIONS & CHANGE REQUESTS
// Paste this entire block into index.js BEFORE app.listen(5000, ...)
// ================================================================

// ── Ensure tables exist ──────────────────────────────────────────
let notificationsTableReady = false;

async function ensureNotificationsTables() {
  if (notificationsTableReady) return;

  // Staff inventory change requests (quantity/price/add item requests)
  await pool.query(`
    CREATE TABLE IF NOT EXISTS change_requests (
      id               SERIAL PRIMARY KEY,
      request_type     TEXT NOT NULL
                         CHECK (request_type IN (
                           'quantity_adjustment',
                           'price_change',
                           'add_item',
                           'remove_item',
                           'other'
                         )),
      part_id          INTEGER REFERENCES inventory(id) ON DELETE SET NULL,
      part_name        TEXT,
      -- What the requester is asking for
      current_value    TEXT,
      requested_value  TEXT,
      notes            TEXT,
      -- Who submitted it
      requested_by_id       INTEGER REFERENCES users(id) ON DELETE SET NULL,
      requested_by_name     TEXT NOT NULL,
      requested_by_username TEXT NOT NULL,
      from_department_id    INTEGER REFERENCES departments(id) ON DELETE SET NULL,
      from_department_name  TEXT,
      -- Workflow
      status       TEXT NOT NULL DEFAULT 'pending'
                     CHECK (status IN ('pending','approved','rejected','partially_approved')),
      handled_by_id   INTEGER REFERENCES users(id) ON DELETE SET NULL,
      handled_by_name TEXT,
      handler_notes   TEXT,
      handled_at      TIMESTAMPTZ,
      created_at      TIMESTAMPTZ DEFAULT NOW()
    )
  `);

  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_change_requests_status
    ON change_requests (status, created_at DESC)
  `);
  await pool.query(`
    CREATE INDEX IF NOT EXISTS idx_change_requests_dept
    ON change_requests (from_department_id)
  `);

  // Notification read-receipts so users can mark items as read
  await pool.query(`
    CREATE TABLE IF NOT EXISTS notification_reads (
      user_id        INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      source         TEXT NOT NULL,  -- 'change_request', 'inventory_change', 'activity'
      source_id      INTEGER NOT NULL,
      read_at        TIMESTAMPTZ DEFAULT NOW(),
      PRIMARY KEY (user_id, source, source_id)
    )
  `);

  notificationsTableReady = true;
}

// ================================================================
// GET /api/notifications
// Returns unified event feed scoped to the caller's role/department.
// Sources: inventory_change_messages + change_requests + activity_log
// ================================================================
app.get("/api/notifications", requireAuth, async (req, res) => {
  try {
    await ensureNotificationsTables();
    const { limit = 40 } = req.query;
    const lim = Math.min(Number(limit) || 40, 200);
    const userId = req.user.id;
    const isManagement = req.isManagement;
    const departmentId = req.user.department_id;

    // ── 1. Inventory change messages (manager edits) ──────────────
    // Management sees all; others see their own department only
    const invChangeCond = isManagement
      ? ""
      : `AND icm.department_id = ${Number(departmentId) || 0}`;

    const invChanges = await pool.query(
      `
      SELECT
        icm.id,
        'inventory_change'            AS event_type,
        'Inventory Updated'           AS title,
        icm.message                   AS body,
        icm.part_name,
        icm.changed_by_full_name      AS actor,
        icm.department_name,
        icm.changes,
        icm.created_at,
        FALSE                         AS is_actionable,
        NULL::text                    AS action_url,
        EXISTS (
          SELECT 1 FROM notification_reads nr
          WHERE nr.user_id = $1
            AND nr.source = 'inventory_change'
            AND nr.source_id = icm.id
        ) AS is_read
      FROM inventory_change_messages icm
      WHERE 1=1 ${invChangeCond}
      ORDER BY icm.created_at DESC
      LIMIT $2
    `,
      [userId, lim],
    );

    // ── 2. Change requests ────────────────────────────────────────
    // Management/store: see all pending + recent
    // Staff/cashier: see own requests
    const crRows = isManagement
      ? await pool.query(
          `
          SELECT
            cr.id,
            'change_request'              AS event_type,
            CASE cr.status
              WHEN 'pending' THEN '⏳ Change Request Pending'
              WHEN 'approved' THEN '✅ Change Request Approved'
              WHEN 'rejected' THEN '❌ Change Request Rejected'
              ELSE '🔄 Change Request Updated'
            END                           AS title,
            COALESCE(cr.notes, cr.request_type) AS body,
            cr.part_name,
            cr.requested_by_name          AS actor,
            cr.from_department_name       AS department_name,
            NULL::jsonb                   AS changes,
            cr.created_at,
            cr.status = 'pending'         AS is_actionable,
            NULL::text                    AS action_url,
            EXISTS (
              SELECT 1 FROM notification_reads nr
              WHERE nr.user_id = $1
                AND nr.source = 'change_request'
                AND nr.source_id = cr.id
            ) AS is_read,
            cr.status,
            cr.request_type,
            cr.current_value,
            cr.requested_value,
            cr.from_department_id
          FROM change_requests cr
          ORDER BY
            CASE cr.status WHEN 'pending' THEN 0 ELSE 1 END,
            cr.created_at DESC
          LIMIT $2
        `,
          [userId, lim],
        )
      : await pool.query(
          `
          SELECT
            cr.id,
            'change_request'              AS event_type,
            CASE cr.status
              WHEN 'pending' THEN '⏳ Your Request is Pending'
              WHEN 'approved' THEN '✅ Your Request was Approved'
              WHEN 'rejected' THEN '❌ Your Request was Rejected'
              ELSE '🔄 Request Updated'
            END                           AS title,
            COALESCE(cr.notes, cr.request_type) AS body,
            cr.part_name,
            cr.requested_by_name          AS actor,
            cr.from_department_name       AS department_name,
            NULL::jsonb                   AS changes,
            cr.created_at,
            FALSE                         AS is_actionable,
            NULL::text                    AS action_url,
            EXISTS (
              SELECT 1 FROM notification_reads nr
              WHERE nr.user_id = $1
                AND nr.source = 'change_request'
                AND nr.source_id = cr.id
            ) AS is_read,
            cr.status,
            cr.request_type,
            cr.current_value,
            cr.requested_value,
            cr.from_department_id
          FROM change_requests cr
          WHERE cr.requested_by_id = $1
          ORDER BY cr.created_at DESC
          LIMIT $2
        `,
          [userId, lim],
        );

    // ── 3. Key activity log events (PO, transfer, large sales) ───
    const activityActions = isManagement
      ? ["CREATE_PO", "RECEIVE_PO", "CANCEL_PO", "CASH_SALE", "CREDIT_SALE"]
      : ["CREATE_PO", "RECEIVE_PO"];

    const activityRows = await pool
      .query(
        `
      SELECT
        al.id,
        CASE al.action
          WHEN 'CREATE_PO'   THEN 'purchase_order'
          WHEN 'RECEIVE_PO'  THEN 'purchase_order'
          WHEN 'CANCEL_PO'   THEN 'purchase_order'
          WHEN 'CASH_SALE'   THEN 'cash_sale'
          WHEN 'CREDIT_SALE' THEN 'credit_sale'
          ELSE 'system'
        END                             AS event_type,
        CASE al.action
          WHEN 'CREATE_PO'   THEN '🛒 Purchase Order Created'
          WHEN 'RECEIVE_PO'  THEN '📦 Purchase Order Received'
          WHEN 'CANCEL_PO'   THEN '🚫 Purchase Order Cancelled'
          WHEN 'CASH_SALE'   THEN '💵 Cash Sale'
          WHEN 'CREDIT_SALE' THEN '📋 Credit Invoice'
          ELSE al.action
        END                             AS title,
        COALESCE(al.description, al.reference) AS body,
        al.reference                    AS part_name,
        al.full_name                    AS actor,
        al.department_name,
        NULL::jsonb                     AS changes,
        al.created_at,
        FALSE                           AS is_actionable,
        NULL::text                      AS action_url,
        EXISTS (
          SELECT 1 FROM notification_reads nr
          WHERE nr.user_id = $1
            AND nr.source = 'activity'
            AND nr.source_id = al.id
        ) AS is_read
      FROM activity_log al
      WHERE al.action = ANY($2::text[])
        ${!isManagement && departmentId ? `AND al.department_id = ${Number(departmentId)}` : ""}
      ORDER BY al.created_at DESC
      LIMIT $3
    `,
        [userId, activityActions, Math.floor(lim / 2)],
      )
      .catch(() => ({ rows: [] }));

    // ── Merge + sort by date ──────────────────────────────────────
    const all = [...invChanges.rows, ...crRows.rows, ...activityRows.rows]
      .sort(
        (a, b) =>
          new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
      )
      .slice(0, lim);

    const unread_count = all.filter((n) => !n.is_read).length;

    res.json({ notifications: all, unread_count });
  } catch (err) {
    console.error("notifications GET:", err);
    res
      .status(500)
      .json({ error: err.message || "Failed to fetch notifications" });
  }
});

// ================================================================
// POST /api/notifications/mark-read
// Mark one or more notifications as read for the current user.
// Body: { items: [ { source: "change_request"|"inventory_change"|"activity", id: number } ] }
// ================================================================
app.post("/api/notifications/mark-read", requireAuth, async (req, res) => {
  try {
    await ensureNotificationsTables();
    const { items } = req.body;
    if (!Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ error: "items array required" });
    }
    for (const { source, id } of items) {
      await pool.query(
        `INSERT INTO notification_reads (user_id, source, source_id)
         VALUES ($1,$2,$3)
         ON CONFLICT DO NOTHING`,
        [req.user.id, source, Number(id)],
      );
    }
    res.json({ marked: items.length });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ================================================================
// POST /api/change-requests
// Staff submits an inventory change request.
// Any authenticated user can submit; management sees it in the bell.
// ================================================================
app.post("/api/change-requests", requireAuth, async (req, res) => {
  try {
    await ensureNotificationsTables();
    const {
      request_type,
      part_id,
      part_name,
      current_value,
      requested_value,
      notes,
    } = req.body;

    if (!request_type) {
      return res.status(400).json({ error: "request_type is required" });
    }
    if (
      ![
        "quantity_adjustment",
        "price_change",
        "add_item",
        "remove_item",
        "other",
      ].includes(request_type)
    ) {
      return res.status(400).json({ error: "Invalid request_type" });
    }

    // Look up department name
    let deptName = null;
    if (req.user.department_id) {
      const dRes = await pool.query(
        "SELECT name FROM departments WHERE id=$1",
        [req.user.department_id],
      );
      deptName = dRes.rows[0]?.name || null;
    }

    const { rows } = await pool.query(
      `INSERT INTO change_requests
         (request_type, part_id, part_name, current_value, requested_value, notes,
          requested_by_id, requested_by_name, requested_by_username,
          from_department_id, from_department_name, status)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,'pending')
       RETURNING *`,
      [
        request_type,
        part_id ? Number(part_id) : null,
        part_name?.trim() || null,
        current_value ? String(current_value) : null,
        requested_value ? String(requested_value) : null,
        notes?.trim() || null,
        req.user.id,
        req.user.full_name || req.user.username,
        req.user.username,
        req.user.department_id || null,
        deptName,
      ],
    );

    await logActivity({
      userId: req.user.id,
      username: req.user.username,
      fullName: req.user.full_name,
      departmentId: req.user.department_id,
      action: "CHANGE_REQUEST",
      module: "inventory",
      reference: part_name || `REQ-${rows[0].id}`,
      description: `${req.user.full_name} requested ${request_type.replace(/_/g, " ")}${part_name ? ` for "${part_name}"` : ""}`,
      ip: req.ip,
    });

    res.status(201).json(rows[0]);
  } catch (err) {
    console.error("change-requests POST:", err);
    res.status(500).json({ error: err.message || "Failed to submit request" });
  }
});

// ================================================================
// GET /api/change-requests
// Management sees all; staff sees their own.
// ================================================================
app.get("/api/change-requests", requireAuth, async (req, res) => {
  try {
    await ensureNotificationsTables();
    const { status } = req.query;

    let q = `
      SELECT cr.*, d.name AS dept_name
      FROM change_requests cr
      LEFT JOIN departments d ON d.id = cr.from_department_id
    `;
    const vals = [];

    if (req.isManagement) {
      if (status && status !== "all") {
        vals.push(status);
        q += ` WHERE cr.status = $${vals.length}`;
      }
    } else {
      vals.push(req.user.id);
      q += ` WHERE cr.requested_by_id = $${vals.length}`;
      if (status && status !== "all") {
        vals.push(status);
        q += ` AND cr.status = $${vals.length}`;
      }
    }

    q += ` ORDER BY CASE cr.status WHEN 'pending' THEN 0 ELSE 1 END, cr.created_at DESC LIMIT 200`;
    const { rows } = await pool.query(q, vals);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ================================================================
// PUT /api/change-requests/:id
// Management approves or rejects a request.
// ================================================================
app.put("/api/change-requests/:id", requireAuth, async (req, res) => {
  if (!req.isManagement) {
    return res.status(403).json({ error: "Management access required" });
  }
  try {
    await ensureNotificationsTables();
    const { status, handler_notes } = req.body;
    if (!["approved", "rejected", "partially_approved"].includes(status)) {
      return res.status(400).json({
        error: "status must be approved, rejected, or partially_approved",
      });
    }

    const { rows } = await pool.query(
      `UPDATE change_requests
       SET status = $1,
           handled_by_id   = $2,
           handled_by_name = $3,
           handler_notes   = $4,
           handled_at      = NOW()
       WHERE id = $5 AND status = 'pending'
       RETURNING *`,
      [
        status,
        req.user.id,
        req.user.full_name || req.user.username,
        handler_notes || null,
        req.params.id,
      ],
    );

    if (!rows.length) {
      return res
        .status(409)
        .json({ error: "Request not found or already handled" });
    }

    await logActivity({
      userId: req.user.id,
      username: req.user.username,
      fullName: req.user.full_name,
      action: `REQUEST_${status.toUpperCase()}`,
      module: "inventory",
      reference: `REQ-${req.params.id}`,
      description: `${req.user.full_name} ${status} request for "${rows[0].part_name || "item"}"`,
      ip: req.ip,
    });

    res.json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ================================================================
// UNITS OF MEASUREMENT
// ================================================================

app.get("/api/units", requireAuth, async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT id, name, abbreviation, is_active, created_at
       FROM units_of_measurement
       ORDER BY name ASC`,
    );
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/units", requireAuth, requireAdmin, async (req, res) => {
  const { name, abbreviation } = req.body;
  if (!name?.trim()) {
    return res.status(400).json({ error: "Unit name is required" });
  }
  try {
    const { rows } = await pool.query(
      `INSERT INTO units_of_measurement (name, abbreviation)
       VALUES ($1, $2)
       RETURNING *`,
      [name.trim().toUpperCase(), abbreviation?.trim() || null],
    );
    res.status(201).json(rows[0]);
  } catch (err) {
    if (err.code === "23505") {
      return res.status(400).json({ error: "Unit already exists" });
    }
    res.status(500).json({ error: err.message });
  }
});

app.put("/api/units/:id", requireAuth, requireAdmin, async (req, res) => {
  const { name, abbreviation, is_active } = req.body;
  try {
    const { rows } = await pool.query(
      `UPDATE units_of_measurement
       SET name = COALESCE($1, name),
           abbreviation = COALESCE($2, abbreviation),
           is_active = COALESCE($3, is_active),
           updated_at = NOW()
       WHERE id = $4
       RETURNING *`,
      [
        name?.trim().toUpperCase() || null,
        abbreviation?.trim() || null,
        is_active,
        req.params.id,
      ],
    );
    if (!rows.length) {
      return res.status(404).json({ error: "Unit not found" });
    }
    res.json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete("/api/units/:id", requireAuth, requireAdmin, async (req, res) => {
  try {
    const { rows } = await pool.query(
      `DELETE FROM units_of_measurement WHERE id = $1 RETURNING *`,
      [req.params.id],
    );
    if (!rows.length) {
      return res.status(404).json({ error: "Unit not found" });
    }
    res.json({ message: "Unit deleted" });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ================================================================
// STOCK GROUPS
// ================================================================

app.get("/api/stock-groups", requireAuth, async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT id, name, description, is_active, created_at
       FROM stock_groups
       ORDER BY name ASC`,
    );
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/stock-groups", requireAuth, requireAdmin, async (req, res) => {
  const { name, description } = req.body;
  if (!name?.trim()) {
    return res.status(400).json({ error: "Stock group name is required" });
  }
  try {
    const { rows } = await pool.query(
      `INSERT INTO stock_groups (name, description)
       VALUES ($1, $2)
       RETURNING *`,
      [name.trim().toUpperCase(), description?.trim() || null],
    );
    res.status(201).json(rows[0]);
  } catch (err) {
    if (err.code === "23505") {
      return res.status(400).json({ error: "Stock group already exists" });
    }
    res.status(500).json({ error: err.message });
  }
});

app.put(
  "/api/stock-groups/:id",
  requireAuth,
  requireAdmin,
  async (req, res) => {
    const { name, description, is_active } = req.body;
    try {
      const { rows } = await pool.query(
        `UPDATE stock_groups
       SET name = COALESCE($1, name),
           description = COALESCE($2, description),
           is_active = COALESCE($3, is_active),
           updated_at = NOW()
       WHERE id = $4
       RETURNING *`,
        [
          name?.trim().toUpperCase() || null,
          description?.trim() || null,
          is_active,
          req.params.id,
        ],
      );
      if (!rows.length) {
        return res.status(404).json({ error: "Stock group not found" });
      }
      res.json(rows[0]);
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },
);

app.delete(
  "/api/stock-groups/:id",
  requireAuth,
  requireAdmin,
  async (req, res) => {
    try {
      const { rows } = await pool.query(
        `DELETE FROM stock_groups WHERE id = $1 RETURNING *`,
        [req.params.id],
      );
      if (!rows.length) {
        return res.status(404).json({ error: "Stock group not found" });
      }
      res.json({ message: "Stock group deleted" });
    } catch (err) {
      res.status(500).json({ error: err.message });
    }
  },
);

// ================================================================
// BRANDS
// ================================================================

app.get("/api/brands", requireAuth, async (req, res) => {
  try {
    const { rows } = await pool.query(
      `SELECT id, name, description, is_active, created_at
       FROM brands
       ORDER BY name ASC`,
    );
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post("/api/brands", requireAuth, requireAdmin, async (req, res) => {
  const { name, description } = req.body;
  if (!name?.trim()) {
    return res.status(400).json({ error: "Brand name is required" });
  }
  try {
    const { rows } = await pool.query(
      `INSERT INTO brands (name, description)
       VALUES ($1, $2)
       RETURNING *`,
      [name.trim().toUpperCase(), description?.trim() || null],
    );
    res.status(201).json(rows[0]);
  } catch (err) {
    if (err.code === "23505") {
      return res.status(400).json({ error: "Brand already exists" });
    }
    res.status(500).json({ error: err.message });
  }
});

app.put("/api/brands/:id", requireAuth, requireAdmin, async (req, res) => {
  const { name, description, is_active } = req.body;
  try {
    const { rows } = await pool.query(
      `UPDATE brands
       SET name = COALESCE($1, name),
           description = COALESCE($2, description),
           is_active = COALESCE($3, is_active),
           updated_at = NOW()
       WHERE id = $4
       RETURNING *`,
      [
        name?.trim().toUpperCase() || null,
        description?.trim() || null,
        is_active,
        req.params.id,
      ],
    );
    if (!rows.length) {
      return res.status(404).json({ error: "Brand not found" });
    }
    res.json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete("/api/brands/:id", requireAuth, requireAdmin, async (req, res) => {
  try {
    const { rows } = await pool.query(
      `DELETE FROM brands WHERE id = $1 RETURNING *`,
      [req.params.id],
    );
    if (!rows.length) {
      return res.status(404).json({ error: "Brand not found" });
    }
    res.json({ message: "Brand deleted" });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ================================================================
// ================================================================
// START
// ================================================================
app.listen(5000, () => console.log("✅ Daryeel server running on port 5000"));
