-- Laxmi Hari Limited: one database for the website, the till (POS) and the
-- back office. A sale at the till and an order on the website change the same
-- stock, so each side sees the other at once.
--
-- Money is stored in cents (KSh × 100). Timestamps are UTC "YYYY-MM-DD HH:MM:SS".

/* ───────────── Shop ───────────── */

-- Single values: shop details, online ordering, receipts, staff permissions.
CREATE TABLE settings (
  key        TEXT PRIMARY KEY,
  value      TEXT NOT NULL DEFAULT '',
  updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

-- One row per weekday. day: 0 = Sunday … 6 = Saturday. Times are 24h "HH:MM"
-- in the shop's timezone (Africa/Nairobi).
CREATE TABLE opening_hours (
  day       INTEGER PRIMARY KEY CHECK (day BETWEEN 0 AND 6),
  opens     TEXT NOT NULL DEFAULT '08:00',
  closes    TEXT NOT NULL DEFAULT '18:00',
  is_closed INTEGER NOT NULL DEFAULT 0
);

-- Public holidays and one-off changes. Overrides the weekly hours for that date.
CREATE TABLE special_hours (
  date      TEXT PRIMARY KEY,           -- YYYY-MM-DD, shop timezone
  is_closed INTEGER NOT NULL DEFAULT 1,
  opens     TEXT,
  closes    TEXT,
  note      TEXT NOT NULL DEFAULT ''
);

/* ───────────── Catalogue ───────────── */

CREATE TABLE categories (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  slug        TEXT NOT NULL UNIQUE,
  name        TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  image_url   TEXT,
  sort_order  INTEGER NOT NULL DEFAULT 0,
  is_visible  INTEGER NOT NULL DEFAULT 1,
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE products (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  category_id     INTEGER NOT NULL REFERENCES categories (id),
  sku             TEXT NOT NULL UNIQUE,         -- the shop's own code, typed or scanned at the till
  barcode         TEXT NOT NULL DEFAULT '',     -- the maker's barcode, when there is one
  name            TEXT NOT NULL,
  brand           TEXT NOT NULL DEFAULT '',
  spec            TEXT NOT NULL DEFAULT '',     -- one line: "Red, black or green and yellow"
  description     TEXT NOT NULL DEFAULT '',
  unit_label      TEXT NOT NULL DEFAULT 'each', -- "100 m roll", "per metre", "box of 100"
  price_cents     INTEGER NOT NULL CHECK (price_cents >= 0), -- including VAT
  was_price_cents INTEGER,                      -- shown struck through when higher than the price
  cost_cents      INTEGER,                      -- what the shop pays; owner only
  stock           INTEGER,                      -- NULL = not counted. May go below 0 when the till
                                                -- sells something the count missed.
  low_stock_at    INTEGER NOT NULL DEFAULT 5,
  bin_location    TEXT NOT NULL DEFAULT '',     -- shelf or bin, printed on pick lists
  image_url       TEXT,
  is_featured     INTEGER NOT NULL DEFAULT 0,   -- on the home page
  is_online       INTEGER NOT NULL DEFAULT 1,   -- shown and sold on the website
  is_active       INTEGER NOT NULL DEFAULT 1,   -- 0 = archived: off the website and the till,
                                                -- kept for old receipts and reports
  max_per_order   INTEGER NOT NULL DEFAULT 50,  -- online only
  sort_order      INTEGER NOT NULL DEFAULT 0,
  created_at      TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at      TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_products_category ON products (category_id, sort_order);
CREATE UNIQUE INDEX idx_products_barcode ON products (barcode) WHERE barcode != '';

-- Every change to a counted product's stock, and why.
CREATE TABLE stock_movements (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  product_id  INTEGER NOT NULL REFERENCES products (id) ON DELETE CASCADE,
  change      INTEGER NOT NULL,              -- +12 received, -2 sold …
  stock_after INTEGER,
  reason      TEXT NOT NULL,                 -- sale | online_order | order_cancelled | refund
                                             -- | received | count | damaged | opening
  ref         TEXT NOT NULL DEFAULT '',      -- receipt or order number
  note        TEXT NOT NULL DEFAULT '',
  actor       TEXT NOT NULL DEFAULT '',
  created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_stock_movements_product ON stock_movements (product_id, id);
CREATE INDEX idx_stock_movements_created ON stock_movements (created_at);

/* ───────────── Sales: online orders and till sales ───────────── */

CREATE TABLE orders (
  id              INTEGER PRIMARY KEY AUTOINCREMENT,
  channel         TEXT NOT NULL CHECK (channel IN ('online', 'pos')),
  code            TEXT NOT NULL UNIQUE,     -- online "LH-7K3M", till "S-…"
  token           TEXT NOT NULL UNIQUE,     -- secret part of the order page and receipt links
  client_ref      TEXT UNIQUE,              -- the till's id for the sale, so a double tap can't
                                            -- record it twice
  op_ref          TEXT,                     -- id of the last guarded change (see pos.server.ts)
  status          TEXT NOT NULL,            -- online: new → picking → ready → completed, or cancelled
                                            -- till: completed
  customer_name   TEXT NOT NULL DEFAULT '',
  customer_phone  TEXT NOT NULL DEFAULT '',
  customer_email  TEXT NOT NULL DEFAULT '',
  notes           TEXT NOT NULL DEFAULT '',
  scheduled_for   TEXT,                     -- online: the pickup time chosen; NULL = as soon as possible
  promised_at     TEXT,                     -- online: when it will be ready
  subtotal_cents  INTEGER NOT NULL,
  discount_cents  INTEGER NOT NULL DEFAULT 0,
  discount_reason TEXT NOT NULL DEFAULT '',
  total_cents     INTEGER NOT NULL,         -- including VAT
  vat_cents       INTEGER NOT NULL DEFAULT 0, -- the VAT inside the total
  paid_cents      INTEGER NOT NULL DEFAULT 0,
  refunded_cents  INTEGER NOT NULL DEFAULT 0,
  payment_status  TEXT NOT NULL DEFAULT 'unpaid', -- unpaid | paid | partially_refunded | refunded
  receipt_no      INTEGER UNIQUE,           -- given when paid
  cashier_id      INTEGER,
  cashier_name    TEXT NOT NULL DEFAULT '',
  is_test         INTEGER NOT NULL DEFAULT 0,
  cancel_reason   TEXT NOT NULL DEFAULT '',
  created_at      TEXT NOT NULL DEFAULT (datetime('now')),
  picking_at      TEXT,
  ready_at        TEXT,
  completed_at    TEXT,
  cancelled_at    TEXT,
  paid_at         TEXT,
  updated_at      TEXT NOT NULL DEFAULT (datetime('now'))
);
-- Online orders in progress (the screens that refresh all day read only these).
CREATE INDEX idx_orders_live ON orders (channel, status, promised_at);
-- Sales figures by when they were paid.
CREATE INDEX idx_orders_paid ON orders (paid_at);
-- Finished in the last few hours, for the orders board.
CREATE INDEX idx_orders_status_updated ON orders (status, updated_at);
CREATE INDEX idx_orders_created ON orders (created_at);

-- What was sold, copied at the time so later price changes never alter old sales.
CREATE TABLE order_items (
  id               INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id         INTEGER NOT NULL REFERENCES orders (id) ON DELETE CASCADE,
  product_id       INTEGER,                 -- may point to an archived product
  sku              TEXT NOT NULL DEFAULT '',
  name             TEXT NOT NULL,
  unit_label       TEXT NOT NULL DEFAULT '',
  bin_location     TEXT NOT NULL DEFAULT '',
  unit_price_cents INTEGER NOT NULL,
  cost_cents       INTEGER,
  quantity         INTEGER NOT NULL CHECK (quantity > 0),
  line_total_cents INTEGER NOT NULL,
  refunded_qty     INTEGER NOT NULL DEFAULT 0,
  picked           INTEGER NOT NULL DEFAULT 0  -- ticked on the pick list
);
CREATE INDEX idx_order_items_order ON order_items (order_id);
CREATE INDEX idx_order_items_product ON order_items (product_id);

-- Money in and out. A sale can be paid in parts (some cash, the rest M-Pesa).
CREATE TABLE payments (
  id             INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id       INTEGER NOT NULL REFERENCES orders (id) ON DELETE CASCADE,
  kind           TEXT NOT NULL CHECK (kind IN ('payment', 'refund')),
  method         TEXT NOT NULL CHECK (method IN ('cash', 'mpesa', 'card', 'other')),
  amount_cents   INTEGER NOT NULL CHECK (amount_cents > 0), -- kept by the shop (cash: after change)
  tendered_cents INTEGER,                   -- cash handed over
  change_cents   INTEGER NOT NULL DEFAULT 0,
  reference      TEXT NOT NULL DEFAULT '',  -- M-Pesa code, card slip number
  staff_id       INTEGER,
  staff_name     TEXT NOT NULL DEFAULT '',
  created_at     TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_payments_order ON payments (order_id);
CREATE INDEX idx_payments_created ON payments (created_at);

-- Timeline on the order page.
CREATE TABLE order_events (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  order_id   INTEGER NOT NULL REFERENCES orders (id) ON DELETE CASCADE,
  status     TEXT NOT NULL,
  note       TEXT NOT NULL DEFAULT '',
  actor      TEXT NOT NULL DEFAULT 'system',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_order_events_order ON order_events (order_id, id);

-- Links online orders to the browser that placed them ("Your orders"). Only
-- the hash of the browser's random token is stored.
CREATE TABLE guest_orders (
  guest_hash TEXT NOT NULL,
  order_id   INTEGER NOT NULL REFERENCES orders (id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT (datetime('now')),
  PRIMARY KEY (guest_hash, order_id)
);
CREATE INDEX idx_guest_orders_order ON guest_orders (order_id);

/* ───────────── Staff ───────────── */

-- Everyone who signs in with their own PIN. The owner's code (OWNER_PIN
-- secret) has no row here: it always works and can't be removed in the app.
-- PINs are stored as a salted SHA-256 hash, never as typed.
CREATE TABLE staff (
  id            INTEGER PRIMARY KEY AUTOINCREMENT,
  name          TEXT NOT NULL,
  role          TEXT NOT NULL CHECK (role IN ('owner', 'manager', 'cashier')),
  pin_salt      TEXT NOT NULL,
  pin_hash      TEXT NOT NULL,
  is_active     INTEGER NOT NULL DEFAULT 1,
  added_by      TEXT NOT NULL DEFAULT '',
  last_login_at TEXT,
  created_at    TEXT NOT NULL DEFAULT (datetime('now')),
  updated_at    TEXT NOT NULL DEFAULT (datetime('now'))
);

-- Sign-in sessions. The cookie holds a random token; only its hash is stored.
CREATE TABLE staff_sessions (
  id           TEXT PRIMARY KEY,
  staff_id     INTEGER,                    -- NULL = signed in with the owner's code
  code_print   TEXT,                       -- which owner code made it: changing the code signs it out
  ip           TEXT,
  user_agent   TEXT,
  created_at   TEXT NOT NULL DEFAULT (datetime('now')),
  last_seen_at TEXT NOT NULL DEFAULT (datetime('now')),
  expires_at   TEXT NOT NULL
);
CREATE INDEX idx_staff_sessions_staff ON staff_sessions (staff_id);

-- Devices someone has signed in on before. If someone starts guessing PINs,
-- sign-in pauses for new devices but keeps working on these (the shop's till).
CREATE TABLE trusted_devices (
  id           TEXT PRIMARY KEY,           -- hash of the device cookie
  created_at   TEXT NOT NULL DEFAULT (datetime('now')),
  last_used_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE login_events (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  staff_id   INTEGER,
  outcome    TEXT NOT NULL,               -- success | bad_pin | locked | paused
  ip         TEXT,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_login_events_ip ON login_events (ip, created_at);
CREATE INDEX idx_login_events_outcome ON login_events (outcome, created_at);

-- Who changed what: prices, stock counts, refunds, the team, settings.
CREATE TABLE activity_log (
  id         INTEGER PRIMARY KEY AUTOINCREMENT,
  actor      TEXT NOT NULL,
  action     TEXT NOT NULL,
  detail     TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_activity_created ON activity_log (created_at);

/* ───────────── Other ───────────── */

-- Rate limiting for public endpoints (searches, order placement).
CREATE TABLE rate_events (
  bucket     TEXT NOT NULL,
  ip         TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX idx_rate_events ON rate_events (bucket, ip, created_at);

-- Photos uploaded from the dashboard. Resized in the browser before upload,
-- so each is well under D1's row limit.
CREATE TABLE media (
  id           TEXT PRIMARY KEY,
  content_type TEXT NOT NULL,
  bytes        BLOB NOT NULL,
  size         INTEGER NOT NULL,
  created_at   TEXT NOT NULL DEFAULT (datetime('now'))
);
