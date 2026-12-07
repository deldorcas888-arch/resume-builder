import {
  createHash,
  randomBytes,
  randomUUID,
  timingSafeEqual
} from "node:crypto";
import { createServer } from "node:http";

const templates = new Set(["ats", "modern", "executive", "creative"]);
const orderIdPattern = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const bearerPattern = /^Bearer ([A-Za-z0-9_-]{43})$/;
const maxBodyBytes = 4096;
const maxRateLimitEntries = 10000;
const maxIntegerToea = 2147483647;

export function createApiServer({
  orders,
  priceToea = null,
  orderLimit = 5,
  orderWindowMs = 60 * 1000,
  now = Date.now
}) {
  if (!orders || typeof orders.createPendingOrder !== "function" || typeof orders.findOrderById !== "function") {
    throw new TypeError("An order repository is required.");
  }

  const rateLimits = new Map();
  const server = createServer((request, response) => {
    applySecurityHeaders(response);
    void routeRequest(request, response, {
      orders,
      priceToea,
      rateLimits,
      orderLimit,
      orderWindowMs,
      now
    }).catch((error) => {
      if (response.headersSent) {
        response.destroy();
        return;
      }
      if (error instanceof HttpError) {
        sendJson(response, error.status, { error: error.code });
        return;
      }
      console.error("Order API request failed", {
        method: request.method,
        path: request.url?.split("?")[0],
        code: error?.code ?? "internal_error"
      });
      sendJson(response, 500, { error: "internal_error" });
    });
  });
  server.headersTimeout = 10_000;
  server.requestTimeout = 15_000;
  server.keepAliveTimeout = 5_000;
  server.maxHeadersCount = 50;
  return server;
}

async function routeRequest(request, response, options) {
  let url;
  try {
    url = new URL(request.url, "http://localhost");
  } catch {
    throw new HttpError(400, "invalid_request");
  }

  if (url.pathname === "/api/orders" && request.method === "POST") {
    await createOrder(request, response, options);
    return;
  }

  const orderMatch = url.pathname.match(/^\/api\/orders\/([^/]+)$/);
  if (orderMatch && request.method === "GET") {
    await getOrder(request, response, orderMatch[1], options.orders);
    return;
  }

  if (url.pathname.startsWith("/api/")) {
    sendJson(response, 404, { error: "not_found" });
    return;
  }

  sendJson(response, 404, { error: "not_found" });
}

async function createOrder(request, response, { orders, priceToea, rateLimits, orderLimit, orderWindowMs, now }) {
  const clientIp = request.socket.remoteAddress ?? "unknown";
  if (!consumeRateLimit(rateLimits, clientIp, orderLimit, orderWindowMs, now())) {
    response.setHeader("Retry-After", String(Math.ceil(orderWindowMs / 1000)));
    sendJson(response, 429, { error: "rate_limited" });
    return;
  }

  if (!Number.isSafeInteger(priceToea) || priceToea <= 0 || priceToea > maxIntegerToea) {
    sendJson(response, 503, { error: "orders_not_configured" });
    return;
  }

  const body = await readJsonBody(request);
  if (
    !body ||
    typeof body !== "object" ||
    Array.isArray(body) ||
    Object.keys(body).some((key) => key !== "template") ||
    typeof body.template !== "string" ||
    !templates.has(body.template)
  ) {
    throw new HttpError(400, "invalid_order");
  }

  const accessToken = randomBytes(32).toString("base64url");
  const order = await orders.createPendingOrder({
    id: randomUUID(),
    template: body.template,
    amountToea: priceToea,
    currency: "PGK",
    accessTokenHash: hashToken(accessToken)
  });

  sendJson(response, 201, {
    orderId: order.id,
    template: order.template,
    amountToea: order.amountToea,
    currency: order.currency,
    status: "pending",
    paymentVerification: "unavailable",
    accessToken
  });
}

async function getOrder(request, response, orderId, orders) {
  if (!orderIdPattern.test(orderId)) {
    sendJson(response, 404, { error: "not_found" });
    return;
  }

  const match = request.headers.authorization?.match(bearerPattern);
  if (!match) {
    sendJson(response, 404, { error: "not_found" });
    return;
  }

  const order = await orders.findOrderById(orderId);
  const tokenHash = hashToken(match[1]);
  if (
    !order ||
    !Buffer.isBuffer(order.accessTokenHash) ||
    order.accessTokenHash.length !== tokenHash.length ||
    !timingSafeEqual(order.accessTokenHash, tokenHash)
  ) {
    sendJson(response, 404, { error: "not_found" });
    return;
  }

  sendJson(response, 200, {
    orderId: order.id,
    template: order.template,
    amountToea: order.amountToea,
    currency: order.currency,
    status: "pending",
    paymentVerification: "unavailable"
  });
}

async function readJsonBody(request) {
  const contentType = request.headers["content-type"]?.split(";")[0].trim().toLowerCase();
  if (contentType !== "application/json") {
    throw new HttpError(415, "json_required");
  }

  const contentLength = Number(request.headers["content-length"]);
  if (Number.isFinite(contentLength) && contentLength > maxBodyBytes) {
    throw new HttpError(413, "request_too_large");
  }

  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > maxBodyBytes) {
      throw new HttpError(413, "request_too_large");
    }
    chunks.push(chunk);
  }

  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new HttpError(400, "invalid_json");
  }
}

function consumeRateLimit(rateLimits, clientIp, limit, windowMs, timestamp) {
  const entry = rateLimits.get(clientIp);
  if (entry && timestamp - entry.startedAt < windowMs) {
    if (entry.count >= limit) return false;
    entry.count += 1;
    return true;
  }

  if (rateLimits.size >= maxRateLimitEntries) {
    for (const [ip, saved] of rateLimits) {
      if (timestamp - saved.startedAt >= windowMs) rateLimits.delete(ip);
    }
    if (rateLimits.size >= maxRateLimitEntries) return false;
  }

  rateLimits.set(clientIp, { startedAt: timestamp, count: 1 });
  return true;
}

function hashToken(token) {
  return createHash("sha256").update(token, "utf8").digest();
}

function applySecurityHeaders(response) {
  response.setHeader("Cache-Control", "no-store");
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("Referrer-Policy", "no-referrer");
  response.setHeader("X-Frame-Options", "DENY");
}

function sendJson(response, status, body) {
  const data = Buffer.from(JSON.stringify(body));
  response.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": data.length
  });
  response.end(data);
}

class HttpError extends Error {
  constructor(status, code) {
    super(code);
    this.status = status;
    this.code = code;
  }
}
