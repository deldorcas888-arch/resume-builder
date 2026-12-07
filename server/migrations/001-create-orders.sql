CREATE TABLE IF NOT EXISTS resume_orders (
  order_id UUID PRIMARY KEY,
  template TEXT NOT NULL CHECK (template IN ('ats', 'modern', 'executive', 'creative')),
  amount_toea INTEGER NOT NULL CHECK (amount_toea > 0),
  currency TEXT NOT NULL CHECK (currency = 'PGK'),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status = 'pending'),
  access_token_hash BYTEA NOT NULL CHECK (octet_length(access_token_hash) = 32),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS resume_orders_created_at_idx
  ON resume_orders (created_at);
