const { Pool } = require("pg");

const pool = new Pool({
  user: "postgres",
  host: "localhost",
  database: "Daryeel", // ← must match the database you created in pgAdmin
  password: "123",
  port: 5432,
});

// Test connection on startup
pool.connect((err, client, release) => {
  if (err) {
    console.error("❌ Database connection failed:", err.message);
    console.error(
      '   Check: is PostgreSQL running? Is the database named "Daryeel"?',
    );
  } else {
    console.log("✅ Connected to PostgreSQL database: Daryeel");
    release();
  }
});

module.exports = pool;
