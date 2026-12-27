-- ==============================================================================
-- Ordura-Partners Independent Database Schema (`S7`)
-- Applied separately to `partner_a_db` (role: `partner_a_app`) and
-- `partner_b_db` (role: `partner_b_app`).
--
-- Isolation & Financial Integrity Invariants:
-- 1. ZERO dependency on or access to ORDURA's PostgreSQL databases.
-- 2. Separate database + non-superuser role per partner prevents cross-partner reads/writes.
-- 3. Every brand-scoped table carries `brand_key` CHECKed against DB-level brand config.
-- 4. Monetary values stored strictly as exact integer minor units (`BIGINT`, 1000 = 1.000 YER).
-- 5. Passwords stored strictly as salted `scrypt` hashes; session tokens as SHA-256 digests.
-- ==============================================================================

CREATE TABLE IF NOT EXISTS partner_schema_migrations (
  version TEXT PRIMARY KEY,
  applied_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS partner_restaurants (
  brand_key TEXT NOT NULL CHECK (brand_key IN ('partner_a', 'partner_b')),
  tenant_id TEXT NOT NULL,
  name_ar TEXT NOT NULL,
  cuisine_ar TEXT NOT NULL,
  description_ar TEXT,
  cover_image TEXT,
  logo_image TEXT,
  city_ar TEXT,
  area_ar TEXT,
  rating_demo NUMERIC(3, 1),
  rating_count_demo INTEGER,
  is_open BOOLEAN NOT NULL DEFAULT TRUE,
  is_demo_unofficial BOOLEAN NOT NULL DEFAULT TRUE,
  promo_tag_ar TEXT,
  delivery_fee_minor BIGINT NOT NULL CHECK (delivery_fee_minor >= 0),
  estimated_minutes INTEGER NOT NULL CHECK (estimated_minutes > 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (brand_key, tenant_id)
);

ALTER TABLE partner_restaurants ADD COLUMN IF NOT EXISTS description_ar TEXT;
ALTER TABLE partner_restaurants ADD COLUMN IF NOT EXISTS cover_image TEXT;
ALTER TABLE partner_restaurants ADD COLUMN IF NOT EXISTS logo_image TEXT;
ALTER TABLE partner_restaurants ADD COLUMN IF NOT EXISTS city_ar TEXT;
ALTER TABLE partner_restaurants ADD COLUMN IF NOT EXISTS area_ar TEXT;
ALTER TABLE partner_restaurants ADD COLUMN IF NOT EXISTS rating_demo NUMERIC(3, 1);
ALTER TABLE partner_restaurants ADD COLUMN IF NOT EXISTS rating_count_demo INTEGER;
ALTER TABLE partner_restaurants ADD COLUMN IF NOT EXISTS is_open BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE partner_restaurants ADD COLUMN IF NOT EXISTS is_demo_unofficial BOOLEAN NOT NULL DEFAULT TRUE;
ALTER TABLE partner_restaurants ADD COLUMN IF NOT EXISTS promo_tag_ar TEXT;

CREATE TABLE IF NOT EXISTS partner_branches (
  brand_key TEXT NOT NULL CHECK (brand_key IN ('partner_a', 'partner_b')),
  branch_id TEXT NOT NULL,
  tenant_id TEXT NOT NULL,
  branch_code TEXT NOT NULL,
  branch_name_ar TEXT NOT NULL,
  city_ar TEXT NOT NULL,
  district_ar TEXT NOT NULL,
  external_store_id TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (brand_key, branch_id),
  FOREIGN KEY (brand_key, tenant_id)
    REFERENCES partner_restaurants (brand_key, tenant_id)
    ON DELETE CASCADE
);

-- Deliberately independent of partner_restaurants FK so outbound catalog syncs for
-- any ORDURA tenant UUID persist cleanly even before partner restaurant onboarding.
CREATE TABLE IF NOT EXISTS partner_catalog_items (
  brand_key TEXT NOT NULL CHECK (brand_key IN ('partner_a', 'partner_b')),
  tenant_id TEXT NOT NULL,
  canonical_menu_item_id TEXT NOT NULL,
  internal_sku TEXT NOT NULL,
  external_item_id TEXT,
  name_ar TEXT NOT NULL,
  description_ar TEXT,
  category_ar TEXT NOT NULL,
  image_url TEXT,
  is_popular BOOLEAN NOT NULL DEFAULT FALSE,
  base_price_minor BIGINT NOT NULL CHECK (base_price_minor >= 0),
  channel_price_minor BIGINT CHECK (channel_price_minor IS NULL OR channel_price_minor >= 0),
  is_published BOOLEAN NOT NULL DEFAULT TRUE,
  is_available BOOLEAN NOT NULL DEFAULT TRUE,
  branch_ids_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  modifiers_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  sync_version BIGINT NOT NULL CHECK (sync_version >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (brand_key, tenant_id, canonical_menu_item_id)
);

ALTER TABLE partner_catalog_items ADD COLUMN IF NOT EXISTS image_url TEXT;
ALTER TABLE partner_catalog_items ADD COLUMN IF NOT EXISTS is_popular BOOLEAN NOT NULL DEFAULT FALSE;

CREATE TABLE IF NOT EXISTS partner_promotions (
  brand_key TEXT NOT NULL CHECK (brand_key IN ('partner_a', 'partner_b')),
  tenant_id TEXT NOT NULL,
  promotion_id TEXT NOT NULL,
  name_ar TEXT NOT NULL,
  badge_ar TEXT NOT NULL,
  discount_type TEXT NOT NULL CHECK (discount_type IN ('PERCENTAGE', 'FIXED_AMOUNT', 'FIXED_PRICE')),
  discount_value BIGINT NOT NULL CHECK (discount_value >= 0),
  target_item_ids_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  target_branch_ids_json JSONB NOT NULL DEFAULT '[]'::jsonb,
  starts_at_iso TEXT NOT NULL,
  ends_at_iso TEXT NOT NULL,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  sync_version BIGINT NOT NULL CHECK (sync_version >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (brand_key, tenant_id, promotion_id)
);

CREATE TABLE IF NOT EXISTS partner_customers (
  customer_id UUID PRIMARY KEY,
  brand_key TEXT NOT NULL CHECK (brand_key IN ('partner_a', 'partner_b')),
  full_name TEXT NOT NULL CHECK (length(btrim(full_name)) >= 2),
  phone TEXT NOT NULL CHECK (length(btrim(phone)) >= 6),
  password_hash TEXT NOT NULL,
  delivery_address TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (brand_key, phone)
);

CREATE TABLE IF NOT EXISTS partner_customer_sessions (
  token_hash TEXT PRIMARY KEY,
  customer_id UUID NOT NULL REFERENCES partner_customers (customer_id) ON DELETE CASCADE,
  brand_key TEXT NOT NULL CHECK (brand_key IN ('partner_a', 'partner_b')),
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_partner_sessions_customer
  ON partner_customer_sessions (customer_id, expires_at);

CREATE TABLE IF NOT EXISTS partner_customer_addresses (
  address_id UUID PRIMARY KEY,
  brand_key TEXT NOT NULL CHECK (brand_key IN ('partner_a', 'partner_b')),
  customer_id UUID NOT NULL REFERENCES partner_customers (customer_id) ON DELETE CASCADE,
  label TEXT NOT NULL CHECK (length(btrim(label)) >= 1),
  city TEXT NOT NULL CHECK (length(btrim(city)) >= 1),
  area TEXT NOT NULL DEFAULT '',
  street_address TEXT NOT NULL CHECK (length(btrim(street_address)) >= 2),
  landmark TEXT NOT NULL DEFAULT '',
  is_default BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_partner_addresses_customer
  ON partner_customer_addresses (brand_key, customer_id, is_default DESC, created_at DESC);

CREATE SEQUENCE IF NOT EXISTS partner_order_seq START WITH 1001 INCREMENT BY 1;

CREATE TABLE IF NOT EXISTS partner_orders (
  order_ref TEXT PRIMARY KEY,
  brand_key TEXT NOT NULL CHECK (brand_key IN ('partner_a', 'partner_b')),
  tenant_id TEXT NOT NULL,
  restaurant_name_ar TEXT NOT NULL,
  branch_id TEXT NOT NULL,
  branch_name_ar TEXT NOT NULL,
  external_store_id TEXT NOT NULL,
  customer_id UUID REFERENCES partner_customers (customer_id) ON DELETE SET NULL,
  customer_name TEXT,
  customer_phone TEXT,
  delivery_address TEXT,
  client_request_id TEXT NOT NULL,
  revision_seq INTEGER NOT NULL CHECK (revision_seq >= 1),
  status TEXT NOT NULL CHECK (
    status IN (
      'NEW',
      'PENDING_CONFIRMATION',
      'PREPARING',
      'READY',
      'OUT_FOR_DELIVERY',
      'DELIVERED',
      'CANCELLED'
    )
  ),
  source_status_raw TEXT NOT NULL,
  currency TEXT NOT NULL DEFAULT 'YER',
  subtotal_minor BIGINT NOT NULL CHECK (subtotal_minor >= 0),
  discount_minor BIGINT NOT NULL CHECK (discount_minor >= 0),
  delivery_fee_minor BIGINT NOT NULL CHECK (delivery_fee_minor >= 0),
  total_minor BIGINT NOT NULL CHECK (total_minor >= 0),
  lines_json JSONB NOT NULL,
  status_timeline_json JSONB NOT NULL,
  placed_at_iso TEXT NOT NULL,
  updated_at_iso TEXT NOT NULL,
  UNIQUE (brand_key, client_request_id)
);

ALTER TABLE partner_orders ADD COLUMN IF NOT EXISTS ordura_operational_status TEXT;
ALTER TABLE partner_orders ADD COLUMN IF NOT EXISTS ordura_reject_reason TEXT;

CREATE INDEX IF NOT EXISTS idx_partner_orders_placed
  ON partner_orders (brand_key, placed_at_iso DESC);

CREATE INDEX IF NOT EXISTS idx_partner_orders_customer
  ON partner_orders (brand_key, customer_id, placed_at_iso DESC);

CREATE TABLE IF NOT EXISTS partner_webhook_outbox (
  delivery_id TEXT PRIMARY KEY,
  order_ref TEXT NOT NULL REFERENCES partner_orders (order_ref) ON DELETE CASCADE,
  brand_key TEXT NOT NULL CHECK (brand_key IN ('partner_a', 'partner_b')),
  path TEXT NOT NULL,
  raw_body_utf8 TEXT NOT NULL,
  event_kind TEXT NOT NULL CHECK (event_kind IN ('ORDER_UPSERT', 'STATUS_CHANGE')),
  canonical_status TEXT NOT NULL,
  source_status_raw TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS partner_webhook_deliveries (
  id BIGSERIAL PRIMARY KEY,
  order_ref TEXT NOT NULL REFERENCES partner_orders (order_ref) ON DELETE CASCADE,
  delivery_id TEXT NOT NULL,
  event_kind TEXT NOT NULL CHECK (event_kind IN ('ORDER_UPSERT', 'STATUS_CHANGE')),
  canonical_status TEXT NOT NULL,
  source_status_raw TEXT NOT NULL,
  attempts INTEGER NOT NULL CHECK (attempts >= 1),
  state TEXT NOT NULL CHECK (state IN ('SIMULATED_LOCAL', 'PENDING', 'ACCEPTED', 'SETTLED', 'RETRYING', 'FAILED')),
  http_status INTEGER,
  ordura_raw_event_id TEXT,
  ordura_derived_state TEXT,
  ordura_final_reason TEXT,
  ordura_succeeded_jobs_count INTEGER,
  ordura_rejected_jobs_count INTEGER,
  ordura_cancelled_jobs_count INTEGER,
  last_error TEXT,
  is_duplicate_replay BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at_iso TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_partner_deliveries_order
  ON partner_webhook_deliveries (order_ref, id ASC);

CREATE TABLE IF NOT EXISTS partner_sync_idempotency_keys (
  brand_key TEXT NOT NULL CHECK (brand_key IN ('partner_a', 'partner_b')),
  idempotency_key TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  tenant_id TEXT NOT NULL,
  sync_version BIGINT NOT NULL,
  outcome TEXT NOT NULL,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (brand_key, idempotency_key)
);

CREATE TABLE IF NOT EXISTS partner_entity_sync_versions (
  brand_key TEXT NOT NULL CHECK (brand_key IN ('partner_a', 'partner_b')),
  entity_key TEXT NOT NULL,
  sync_version BIGINT NOT NULL CHECK (sync_version >= 0),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (brand_key, entity_key)
);

CREATE TABLE IF NOT EXISTS partner_sync_audit_log (
  id BIGSERIAL PRIMARY KEY,
  brand_key TEXT NOT NULL CHECK (brand_key IN ('partner_a', 'partner_b')),
  idempotency_key TEXT NOT NULL,
  received_at_iso TEXT NOT NULL,
  entity_type TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  sync_version BIGINT NOT NULL,
  outcome TEXT NOT NULL CHECK (outcome IN ('APPLIED', 'DUPLICATE_IGNORED', 'STALE_VERSION_IGNORED')),
  summary_ar TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_partner_sync_audit_recent
  ON partner_sync_audit_log (brand_key, id DESC);
