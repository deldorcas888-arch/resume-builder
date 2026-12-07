import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { Pool } from "pg";

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error("DATABASE_URL must be configured before running migrations.");
}

const migrationPath = new URL("./migrations/001-create-orders.sql", import.meta.url);
const migration = await readFile(fileURLToPath(migrationPath), "utf8");
const pool = new Pool({
  connectionString: databaseUrl,
  ssl: process.env.NODE_ENV === "production" ? { rejectUnauthorized: true } : undefined
});

try {
  await pool.query(migration);
  console.log("Order database migration applied.");
} finally {
  await pool.end();
}
