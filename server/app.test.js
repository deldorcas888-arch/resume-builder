import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { once } from "node:events";
import test from "node:test";
import { createApiServer } from "./app.js";

async function startServer(options = {}) {
  const savedOrders = new Map();
  const orders = {
    async createPendingOrder(order) {
      const saved = { ...order, status: "pending", createdAt: new Date() };
      savedOrders.set(saved.id, saved);
      return saved;
    },
    async findOrderById(id) {
      return savedOrders.get(id) ?? null;
    }
  };
  const server = createApiServer({ orders, priceToea: 3500, ...options });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  return {
    orders: savedOrders,
    url: `http://127.0.0.1:${address.port}`,
    close: () => new Promise((resolve, reject) => {
      server.close((error) => error ? reject(error) : resolve());
    })
  };
}

test("creates pending orders using server pricing and hashed access tokens", async (t) => {
  const app = await startServer();
  t.after(app.close);

  const response = await fetch(`${app.url}/api/orders`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ template: "modern" })
  });
  const body = await response.json();
  const stored = app.orders.get(body.orderId);

  assert.equal(response.status, 201);
  assert.equal(body.amountToea, 3500);
  assert.equal(body.currency, "PGK");
  assert.equal(body.status, "pending");
  assert.equal(body.paymentVerification, "unavailable");
  assert.match(body.accessToken, /^[A-Za-z0-9_-]{43}$/);
  assert.deepEqual(stored.accessTokenHash, createHash("sha256").update(body.accessToken).digest());
  assert.equal(stored.status, "pending");
  assert.equal(response.headers.get("cache-control"), "no-store");
});

test("only the order capability token can read pending status", async (t) => {
  const app = await startServer();
  t.after(app.close);

  const createdResponse = await fetch(`${app.url}/api/orders`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ template: "ats" })
  });
  const created = await createdResponse.json();

  const unauthorized = await fetch(`${app.url}/api/orders/${created.orderId}`);
  assert.equal(unauthorized.status, 404);

  const wrongToken = await fetch(`${app.url}/api/orders/${created.orderId}`, {
    headers: { authorization: `Bearer ${"A".repeat(43)}` }
  });
  assert.equal(wrongToken.status, 404);

  const authorized = await fetch(`${app.url}/api/orders/${created.orderId}`, {
    headers: { authorization: `Bearer ${created.accessToken}` }
  });
  const status = await authorized.json();
  assert.equal(authorized.status, 200);
  assert.equal(status.status, "pending");
  assert.equal(status.paymentVerification, "unavailable");
  assert.equal(status.accessToken, undefined);
});

test("rejects client-controlled price and payment status", async (t) => {
  const app = await startServer();
  t.after(app.close);

  const response = await fetch(`${app.url}/api/orders`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ template: "modern", amountToea: 1, status: "paid" })
  });

  assert.equal(response.status, 400);
  assert.equal(app.orders.size, 0);
});

test("keeps order creation unavailable until a server price is configured", async (t) => {
  const app = await startServer({ priceToea: null });
  t.after(app.close);

  const response = await fetch(`${app.url}/api/orders`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ template: "creative" })
  });

  assert.equal(response.status, 503);
  assert.equal(app.orders.size, 0);
});

test("keeps order creation unavailable when configured price exceeds database range", async (t) => {
  const app = await startServer({ priceToea: 2147483648 });
  t.after(app.close);

  const response = await fetch(`${app.url}/api/orders`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ template: "creative" })
  });

  assert.equal(response.status, 503);
  assert.equal(app.orders.size, 0);
});

test("does not expose a verification or payment-state mutation route", async (t) => {
  const app = await startServer();
  t.after(app.close);

  const response = await fetch(`${app.url}/api/orders/00000000-0000-4000-8000-000000000000/verify`, {
    method: "POST"
  });

  assert.equal(response.status, 404);
});

test("rejects unsupported templates and non-JSON bodies", async (t) => {
  const app = await startServer();
  t.after(app.close);

  const invalidTemplate = await fetch(`${app.url}/api/orders`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ template: "unknown" })
  });
  assert.equal(invalidTemplate.status, 400);

  const nonJson = await fetch(`${app.url}/api/orders`, {
    method: "POST",
    headers: { "content-type": "text/plain" },
    body: "template=modern"
  });
  assert.equal(nonJson.status, 415);
  assert.equal(app.orders.size, 0);
});

test("rate limits pending order creation per remote address", async (t) => {
  const app = await startServer({ orderLimit: 1 });
  t.after(app.close);

  const createRequest = () => fetch(`${app.url}/api/orders`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ template: "executive" })
  });

  assert.equal((await createRequest()).status, 201);
  const limited = await createRequest();
  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get("retry-after"), "60");
});
