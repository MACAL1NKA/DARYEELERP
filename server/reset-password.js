// ================================================================
// Daryeel ERP - Admin Password Reset
// ================================================================
// Examples:
//   node reset-password.js --password admin123
//   node reset-password.js --username admin --password "NewStrongPassword"
//   npm run reset-admin -- --password admin123
//
// PowerShell environment variable example:
//   $env:ADMIN_PASSWORD="admin123"; node reset-password.js
//
// This is useful after moving the system to a new computer:
//   1. Restore/import the PostgreSQL database schema.
//   2. Make sure server/db.js points to the correct database.
//   3. Run this script from the server folder.
// ================================================================

const bcrypt = require("bcrypt");

const DEFAULT_USERNAME = "admin";
const DEFAULT_PASSWORD = "admin123";
const SALT_ROUNDS = 10;

function readOption(name) {
  const prefix = `--${name}=`;
  const index = process.argv.findIndex((arg) => arg === `--${name}`);
  const inline = process.argv.find((arg) => arg.startsWith(prefix));

  if (inline) return inline.slice(prefix.length);
  if (index >= 0) return process.argv[index + 1];
  return null;
}

function printHelp() {
  console.log(`
Daryeel ERP admin password reset

Usage:
  node reset-password.js --password <password>
  node reset-password.js --username <username> --password <password>

Environment variables:
  ADMIN_USERNAME   Defaults to admin
  ADMIN_PASSWORD   Defaults to admin123 when not provided
`);
}

async function ensureAdminDepartment(client) {
  const { rows: existing } = await client.query(
    "SELECT id FROM departments WHERE name = $1 LIMIT 1",
    ["Admin Department"],
  );

  if (existing[0]) return existing[0].id;

  const { rows } = await client.query(
    `INSERT INTO departments (name, type, is_active)
     VALUES ($1, 'management', true)
     RETURNING id`,
    ["Admin Department"],
  );

  return rows[0].id;
}

async function resetAdminPassword() {
  if (process.argv.includes("--help") || process.argv.includes("-h")) {
    printHelp();
    return;
  }

  const username =
    readOption("username") || process.env.ADMIN_USERNAME || DEFAULT_USERNAME;
  const password =
    readOption("password") || process.env.ADMIN_PASSWORD || DEFAULT_PASSWORD;

  if (!username.trim() || !password) {
    console.error("Username and password are required.");
    process.exitCode = 1;
    return;
  }

  const pool = require("./db");
  let client;

  try {
    client = await pool.connect();
    console.log("Generating password hash...");
    const hash = await bcrypt.hash(password, SALT_ROUNDS);

    await client.query("BEGIN");

    const adminDepartmentId = await ensureAdminDepartment(client);

    const updateResult = await client.query(
      `UPDATE users
       SET password_hash = $1,
           role = 'admin',
           is_active = true,
           department_id = COALESCE(department_id, $2)
       WHERE username = $3
       RETURNING id, username, full_name, role`,
      [hash, adminDepartmentId, username.toLowerCase().trim()],
    );

    if (updateResult.rows.length === 0) {
      console.log("Admin user not found. Creating account...");
      await client.query(
        `INSERT INTO users
           (username, full_name, password_hash, role, is_active, department_id)
         VALUES ($1, $2, $3, 'admin', true, $4)`,
        [
          username.toLowerCase().trim(),
          "System Administrator",
          hash,
          adminDepartmentId,
        ],
      );
    }

    await client.query("COMMIT");

    console.log("Admin login is ready.");
    console.log("---------------------------------");
    console.log("Username:", username.toLowerCase().trim());
    console.log("Password:", password);
    console.log("---------------------------------");
    console.log("Use this password to log in, then change it inside the system.");
  } catch (err) {
    if (client) await client.query("ROLLBACK").catch(() => {});
    console.error("Password reset failed:", err.message);
    console.error(
      "Check that PostgreSQL is running, the database exists, and server/db.js has the correct credentials.",
    );
    process.exitCode = 1;
  } finally {
    if (client) client.release();
    await pool.end();
  }
}

resetAdminPassword();
