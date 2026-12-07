import { Pool } from "pg";
import { createApiServer } from "./app.js";
import { createOrdersRepository } from "./orders-repository.js";

const databaseUrl = process.env.DATABASE_URL;
if (!databaseUrl) {
  throw new Error("DATABASE_URL must be configured before starting the order service.");
}

const priceToea = parsePrice(process.env.RESUME_PRICE_TOEA);
const port = parsePort(process.env.PORT);
const host = process.env.HOST || "127.0.0.1";
const pool = new Pool({
  connectionString: databaseUrl,
  connectionTimeoutMillis: 10_000,
  idleTimeoutMillis: 30_000,
  statement_timeout: 5_000,
  ssl: process.env.NODE_ENV === "production" ? { rejectUnauthorized: true } : undefined
});

await pool.query("SELECT 1");

const server = createApiServer({
  orders: createOrdersRepository(pool),
  priceToea
});

server.listen(port, host, () => {
  console.log(`Order service listening on ${host}:${port}`);
  if (priceToea === null) {
    console.warn("Order creation is disabled until RESUME_PRICE_TOEA is set.");
  }
  console.warn("CellMoni verification and payment state transitions are disabled.");
});

async function shutdown() {
  server.close(async (error) => {
    await pool.end();
    if (error) {
      console.error("Order service shutdown failed", { code: error.code });
      process.exitCode = 1;
    }
  });
}

process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);

function parsePrice(value) {
  if (value === undefined || value === "") return null;
  if (!/^[1-9]\d*$/.test(value)) {
    throw new Error("RESUME_PRICE_TOEA must be a positive whole number of toea.");
  }
  const amount = Number(value);
  if (!Number.isSafeInteger(amount) || amount > 2147483647) {
    throw new Error("RESUME_PRICE_TOEA is outside the supported range.");
  }
  return amount;
}

function parsePort(value) {
  const port = value === undefined ? 3000 : Number(value);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("PORT must be a valid TCP port.");
  }
  return port;
}
