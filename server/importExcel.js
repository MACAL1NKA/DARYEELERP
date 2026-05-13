// ================================================================
// Daryeel ERP - Excel Inventory Import
// ================================================================
// Examples:
//   node importExcel.js
//   node importExcel.js --file inventory.xlsx
//   node importExcel.js --file "C:\path\to\inventory.xlsx" --location "Main Store"
//   node importExcel.js --dry-run
//
// Supports the current inventory sheet columns:
//   No:, DESCRIPTION, GROUP, P.NUMBER, BRAND, Quantity, UNIT,
//   C.1 PRICE, C.2 PRICE, S. PRICE
// ================================================================

const path = require("path");
const XLSX = require("xlsx");

const DEFAULT_LOCATION = {
  name: "Main Store",
  type: "store",
  address: "Main stock location",
};

const HEADER_ALIASES = {
  serial_no: ["no", "no:", "serial no", "serial", "s/no", "#"],
  description: ["description", "part name", "item", "item name", "name"],
  item_group: ["group", "item group", "category"],
  part_number: ["p.number", "p number", "part number", "part no", "part no."],
  brand: ["brand", "barand", "make"],
  quantity: ["quantity", "qty", "qnty"],
  unit: ["unit", "unit of measurement", "unit of measuremen", "uom"],
  cost_price: ["c.1 price", "c1 price", "c.1", "c1", "cost one", "cost price", "c.price"],
  cost_two_price: ["c.2 price", "c2 price", "c.2", "c2", "cost two"],
  selling_price: ["s. price", "s price", "selling price", "sale price", "retail price"],
};

function readOption(name) {
  const prefix = `--${name}=`;
  const index = process.argv.findIndex((arg) => arg === `--${name}`);
  const inline = process.argv.find((arg) => arg.startsWith(prefix));

  if (inline) return inline.slice(prefix.length);
  if (index >= 0) return process.argv[index + 1];
  return null;
}

function hasFlag(name) {
  return process.argv.includes(`--${name}`);
}

function printHelp() {
  console.log(`
Daryeel ERP Excel inventory import

Usage:
  node importExcel.js
  node importExcel.js --file <xlsx-file>
  node importExcel.js --location "Main Store"
  node importExcel.js --sheet "Sheet2"
  node importExcel.js --dry-run

Default file:
  server/inventory.xlsx

Import behavior:
  - Updates inventory metadata, quantity, unit, C.1, C.2, and S. price.
  - Matches existing rows by P.NUMBER + BRAND + DESCRIPTION first.
  - Falls back to serial number, then description/group/brand when needed.
  - Sets the selected store location stock to the Excel quantity.
`);
}

function normalizeHeader(value) {
  return String(value || "")
    .trim()
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/[_.-]+/g, ".")
    .replace(/\s*\.\s*/g, ".");
}

function normalizeText(value) {
  return String(value || "").trim();
}

function normalizeKey(value) {
  return normalizeText(value).toUpperCase().replace(/\s+/g, " ");
}

function cleanNumber(value) {
  if (value === undefined || value === null || value === "" || value === "-*") {
    return 0;
  }

  const cleaned = String(value).replace(/,/g, "").replace(/[^0-9.-]/g, "");
  const parsed = Number.parseFloat(cleaned);
  return Number.isFinite(parsed) ? parsed : 0;
}

function money(value) {
  return Math.round((cleanNumber(value) + Number.EPSILON) * 100) / 100;
}

function resolveExcelPath() {
  const requestedFile =
    readOption("file") || process.env.INVENTORY_EXCEL_FILE || "inventory.xlsx";

  return path.isAbsolute(requestedFile)
    ? requestedFile
    : path.resolve(__dirname, requestedFile);
}

function resolveLocationName() {
  return readOption("location") || process.env.INVENTORY_IMPORT_LOCATION || DEFAULT_LOCATION.name;
}

function mapHeaders(rawRow) {
  const result = {};
  const normalizedHeaders = new Map(
    Object.keys(rawRow).map((header) => [normalizeHeader(header), header]),
  );

  for (const [field, aliases] of Object.entries(HEADER_ALIASES)) {
    const matchedAlias = aliases
      .map(normalizeHeader)
      .find((alias) => normalizedHeaders.has(alias));
    result[field] = matchedAlias ? rawRow[normalizedHeaders.get(matchedAlias)] : "";
  }

  return result;
}

function normalizeRow(rawRow) {
  const row = mapHeaders(rawRow);
  const description = normalizeText(row.description);
  const itemGroup = normalizeText(row.item_group);
  const partNumber = normalizeText(row.part_number);
  const brand = normalizeText(row.brand);
  const unit = normalizeText(row.unit) || "PC";
  const c1 = money(row.cost_price);
  const c2 = money(row.cost_two_price || c1);
  const sellingPrice = money(row.selling_price || c2);

  if (!description && !partNumber) return null;

  return {
    serial_no: normalizeText(row.serial_no),
    part_name: description || partNumber,
    item_group: itemGroup,
    part_number: partNumber,
    brand,
    quantity: cleanNumber(row.quantity),
    unit,
    cost_price: c1,
    cost_two_price: c2,
    selling_price: sellingPrice,
  };
}

function importKey(item) {
  const richKey = [item.part_number, item.brand, item.part_name]
    .map(normalizeKey)
    .join("|");
  if (richKey.replace(/\|/g, "")) return `rich:${richKey}`;
  if (item.serial_no) return `serial:${normalizeKey(item.serial_no)}`;
  return `desc:${[item.part_name, item.item_group, item.brand].map(normalizeKey).join("|")}`;
}

function aggregateRows(rawRows) {
  const map = new Map();
  let skipped = 0;

  for (const rawRow of rawRows) {
    const item = normalizeRow(rawRow);
    if (!item) {
      skipped += 1;
      continue;
    }

    const key = importKey(item);
    if (!map.has(key)) {
      map.set(key, item);
      continue;
    }

    const existing = map.get(key);
    existing.quantity += item.quantity;
    existing.cost_price = item.cost_price || existing.cost_price;
    existing.cost_two_price = item.cost_two_price || existing.cost_two_price;
    existing.selling_price = item.selling_price || existing.selling_price;
    existing.serial_no = existing.serial_no || item.serial_no;
  }

  return { rows: Array.from(map.values()), skipped };
}

async function ensureImportSchema(client) {
  await client.query(`
    ALTER TABLE inventory
      ADD COLUMN IF NOT EXISTS serial_no TEXT,
      ADD COLUMN IF NOT EXISTS item_group TEXT,
      ADD COLUMN IF NOT EXISTS part_number TEXT,
      ADD COLUMN IF NOT EXISTS brand TEXT,
      ADD COLUMN IF NOT EXISTS cost_two_price DECIMAL(15, 2) NOT NULL DEFAULT 0
  `);
  await client.query(`
    UPDATE inventory
    SET cost_two_price = COALESCE(NULLIF(cost_two_price, 0), selling_price, cost_price, 0)
    WHERE cost_two_price IS NULL OR cost_two_price = 0
  `);
}

async function ensureStoreLocation(client, locationName) {
  const { rows: existing } = await client.query(
    "SELECT id FROM locations WHERE LOWER(name) = LOWER($1) LIMIT 1",
    [locationName],
  );

  if (existing[0]) {
    await client.query(
      "UPDATE locations SET type = $1, is_active = true WHERE id = $2",
      [DEFAULT_LOCATION.type, existing[0].id],
    );
    return existing[0].id;
  }

  const { rows } = await client.query(
    `INSERT INTO locations (name, type, address, is_active)
     VALUES ($1, $2, $3, true)
     RETURNING id`,
    [locationName, DEFAULT_LOCATION.type, DEFAULT_LOCATION.address],
  );

  return rows[0].id;
}

async function findInventoryItem(client, item) {
  const searches = [];
  const values = [];

  if (item.part_number && item.brand && item.part_name) {
    values.push(item.part_number, item.brand, item.part_name);
    searches.push(
      `(LOWER(TRIM(part_number)) = LOWER(TRIM($1))
        AND LOWER(TRIM(COALESCE(brand, ''))) = LOWER(TRIM($2))
        AND LOWER(TRIM(part_name)) = LOWER(TRIM($3)))`,
    );
  }

  if (item.serial_no) {
    values.push(item.serial_no);
    searches.push(`LOWER(TRIM(COALESCE(serial_no, ''))) = LOWER(TRIM($${values.length}))`);
  }

  if (!searches.length && item.part_name) {
    values.push(item.part_name, item.item_group || "", item.brand || "");
    const start = values.length - 2;
    searches.push(
      `(LOWER(TRIM(part_name)) = LOWER(TRIM($${start}))
        AND LOWER(TRIM(COALESCE(item_group, ''))) = LOWER(TRIM($${start + 1}))
        AND LOWER(TRIM(COALESCE(brand, ''))) = LOWER(TRIM($${start + 2})))`,
    );
  }

  if (!searches.length) return null;

  const { rows } = await client.query(
    `SELECT id
     FROM inventory
     WHERE ${searches.join(" OR ")}
     ORDER BY
       CASE WHEN part_number IS NOT NULL AND part_number <> '' THEN 0 ELSE 1 END,
       id ASC
     LIMIT 1`,
    values,
  );

  return rows[0] || null;
}

async function upsertInventoryItem(client, item) {
  const existingItem = await findInventoryItem(client, item);
  const values = [
    item.serial_no || null,
    item.part_name.toUpperCase(),
    item.item_group || null,
    item.part_number || null,
    item.brand || null,
    item.unit || "PC",
    item.quantity,
    item.cost_price,
    item.cost_two_price,
    item.selling_price,
  ];

  if (existingItem) {
    const { rows } = await client.query(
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
       RETURNING id, part_name`,
      [...values, existingItem.id],
    );

    return { ...rows[0], quantity: item.quantity, existed: true };
  }

  const { rows } = await client.query(
    `INSERT INTO inventory
       (serial_no, part_name, item_group, part_number, brand, unit,
        quantity, cost_price, cost_two_price, selling_price)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)
     RETURNING id, part_name`,
    values,
  );

  return { ...rows[0], quantity: item.quantity, existed: false };
}

async function setLocationStock(client, item, locationId) {
  const { rows } = await client.query(
    `SELECT quantity
     FROM stock_levels
     WHERE part_id = $1 AND location_id = $2
     FOR UPDATE`,
    [item.id, locationId],
  );

  const previousQuantity = Number(rows[0]?.quantity || 0);
  const newQuantity = Number(item.quantity || 0);
  const changeQuantity = newQuantity - previousQuantity;

  await client.query(
    `INSERT INTO stock_levels
       (part_id, location_id, quantity, min_reorder_level)
     VALUES ($1, $2, $3, 5)
     ON CONFLICT (part_id, location_id)
     DO UPDATE SET
       quantity = EXCLUDED.quantity,
       updated_at = NOW()`,
    [item.id, locationId, newQuantity],
  );

  if (changeQuantity !== 0) {
    await client.query(
      `INSERT INTO stock_movements
         (part_id, location_id, change_qty, reason, reference, performed_by)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [
        item.id,
        locationId,
        changeQuantity,
        item.existed ? "Adjustment" : "Opening Stock",
        "EXCEL-IMPORT",
        "importExcel",
      ],
    );
  }
}

async function importData() {
  if (process.argv.includes("--help") || process.argv.includes("-h")) {
    printHelp();
    return;
  }

  const excelPath = resolveExcelPath();
  const sheetOption = readOption("sheet");
  const locationName = resolveLocationName();
  const dryRun = hasFlag("dry-run");
  let pool;
  let client;

  try {
    const workbook = XLSX.readFile(excelPath);
    const sheetName = sheetOption || workbook.SheetNames[0];
    if (!workbook.Sheets[sheetName]) {
      throw new Error(`Sheet "${sheetName}" not found. Available: ${workbook.SheetNames.join(", ")}`);
    }

    const rawRows = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName], {
      defval: "",
    });
    const aggregated = aggregateRows(rawRows);

    console.log(`Excel file: ${excelPath}`);
    console.log(`Sheet: ${sheetName}`);
    console.log(`Raw rows found: ${rawRows.length}`);
    console.log(`Import rows after duplicate aggregation: ${aggregated.rows.length}`);
    console.log(`Skipped blank rows: ${aggregated.skipped}`);
    console.log(`Assigning stock to: ${locationName}`);

    if (dryRun) {
      console.log("");
      console.log("Dry run only. First 5 parsed rows:");
      console.table(aggregated.rows.slice(0, 5));
      return;
    }

    pool = require("./db");
    client = await pool.connect();
    await client.query("BEGIN");
    await ensureImportSchema(client);

    const locationId = await ensureStoreLocation(client, locationName);
    let createdCount = 0;
    let updatedCount = 0;

    for (let index = 0; index < aggregated.rows.length; index += 1) {
      const item = await upsertInventoryItem(client, aggregated.rows[index]);
      await setLocationStock(client, item, locationId);

      if (item.existed) updatedCount += 1;
      else createdCount += 1;

      const processedCount = createdCount + updatedCount;
      if (processedCount % 500 === 0) {
        console.log(`Progress: ${processedCount} items processed...`);
      }
    }

    await client.query("COMMIT");

    console.log("");
    console.log("Import complete.");
    console.log("---------------------------------");
    console.log("Created:", createdCount);
    console.log("Updated:", updatedCount);
    console.log("Skipped blank rows:", aggregated.skipped);
    console.log("Location:", locationName);
    console.log("---------------------------------");
  } catch (err) {
    if (client) await client.query("ROLLBACK").catch(() => {});
    console.error("");
    console.error("Import failed:", err.message);
    console.error(
      "Check that PostgreSQL is running, server/db.js is correct, and the Excel file exists.",
    );
    process.exitCode = 1;
  } finally {
    if (client) client.release();
    if (pool) await pool.end();
  }
}

importData();
