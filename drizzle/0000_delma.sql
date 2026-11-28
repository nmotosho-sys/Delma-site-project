CREATE TABLE orders (
  id TEXT PRIMARY KEY, customer TEXT NOT NULL, email TEXT NOT NULL, category TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK(quantity > 0), due TEXT NOT NULL, notes TEXT NOT NULL,
  stage TEXT NOT NULL DEFAULT 'Quote requested', total INTEGER, currency TEXT,
  updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
--> statement-breakpoint
CREATE TABLE stock (
  id TEXT PRIMARY KEY, sku TEXT UNIQUE NOT NULL, name TEXT NOT NULL, unit TEXT NOT NULL,
  quantity INTEGER NOT NULL CHECK(quantity >= 0), reorder INTEGER NOT NULL CHECK(reorder >= 0), version INTEGER NOT NULL DEFAULT 0
);
--> statement-breakpoint
CREATE TABLE payments (
  id TEXT PRIMARY KEY, order_id TEXT NOT NULL REFERENCES orders(id), amount INTEGER NOT NULL CHECK(amount > 0),
  reference TEXT NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE(order_id, reference)
);
--> statement-breakpoint
CREATE TABLE production_events (
  id TEXT PRIMARY KEY, order_id TEXT NOT NULL REFERENCES orders(id), stage TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
--> statement-breakpoint
CREATE TRIGGER record_stage_change AFTER UPDATE OF stage ON orders
WHEN OLD.stage <> NEW.stage
BEGIN
  INSERT INTO production_events (id, order_id, stage) VALUES (lower(hex(randomblob(16))), NEW.id, NEW.stage);
END;



