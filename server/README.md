# Order service (fail-closed)

This Node.js/PostgreSQL service creates durable, unpaid resume orders. It does not initiate CellMoni payments, accept payment callbacks, or mark an order paid. Checkout and PDF delivery in the browser must remain disabled until Digicel provides the merchant API contract and the provider adapter is implemented and tested.

## Local setup

1. Use Node.js 22.13 or newer and PostgreSQL.
2. Copy `.env.example` to `.env`, then set `DATABASE_URL` and `RESUME_PRICE_TOEA`. The price is configured in whole toea (100 toea = PGK 1); leaving it blank keeps order creation unavailable.
3. Run `npm install`, then `npm run db:migrate`, then `npm start`.
4. The API listens on `http://127.0.0.1:3000` by default. Set `HOST=0.0.0.0` only behind a trusted HTTPS reverse proxy.

## API

- `POST /api/orders` with `{"template":"modern"}` creates a pending order. The server chooses the price and returns a random access token once.
- `GET /api/orders/:orderId` requires `Authorization: Bearer <accessToken>` and returns only the pending status.

Access tokens are stored as SHA-256 hashes. The API deliberately has no payment, webhook, or status-transition endpoint, and it does not enable cross-origin requests. Do not add a client-controlled `paid` state. Add CellMoni verification only from the official merchant integration contract, including its authentication, signed callback/status lookup, replay-protection, and amount/currency rules.

The in-process order rate limit uses the direct TCP peer address and intentionally ignores forwarded-IP headers. Apply an additional rate limit at the trusted reverse proxy for public deployments.
