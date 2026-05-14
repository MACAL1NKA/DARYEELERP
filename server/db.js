const { Pool } = require("pg");

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: {
    rejectUnauthorized: false,
  },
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
