-- Large fixture: a made-up commerce and content platform, 89 tables plus one
-- partition (90 in the snapshot) in six
-- schemas, with cross-schema, composite and self-referencing foreign keys.
CREATE SCHEMA auth;
CREATE SCHEMA billing;
CREATE SCHEMA catalog;
CREATE SCHEMA content;
CREATE SCHEMA ops;

-- auth (12) ------------------------------------------------------------------
CREATE TABLE auth.users (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL UNIQUE,
  email_verified_at timestamptz,
  password_hash text,
  locale varchar(10) NOT NULL DEFAULT 'en',
  created_at timestamptz NOT NULL DEFAULT now(),
  deleted_at timestamptz
);
CREATE TABLE auth.organisations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  slug text NOT NULL UNIQUE,
  name text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE auth.memberships (
  organisation_id uuid NOT NULL REFERENCES auth.organisations (id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  role text NOT NULL DEFAULT 'member',
  joined_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (organisation_id, user_id)
);
CREATE INDEX memberships_user_idx ON auth.memberships (user_id);
CREATE TABLE auth.sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  ip inet,
  user_agent text,
  expires_at timestamptz NOT NULL
);
CREATE INDEX sessions_user_idx ON auth.sessions (user_id);
CREATE TABLE auth.identities (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  provider text NOT NULL,
  subject text NOT NULL,
  UNIQUE (provider, subject)
);
CREATE TABLE auth.api_keys (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES auth.organisations (id) ON DELETE CASCADE,
  created_by uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  prefix char(8) NOT NULL UNIQUE,
  hash bytea NOT NULL,
  scopes text[] NOT NULL DEFAULT '{}',
  last_used_at timestamptz
);
CREATE TABLE auth.roles (
  id serial PRIMARY KEY,
  name text NOT NULL UNIQUE,
  description text
);
CREATE TABLE auth.permissions (
  id serial PRIMARY KEY,
  code text NOT NULL UNIQUE
);
CREATE TABLE auth.role_permissions (
  role_id integer NOT NULL REFERENCES auth.roles (id) ON DELETE CASCADE,
  permission_id integer NOT NULL REFERENCES auth.permissions (id) ON DELETE CASCADE,
  PRIMARY KEY (role_id, permission_id)
);
CREATE TABLE auth.user_roles (
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  role_id integer NOT NULL REFERENCES auth.roles (id) ON DELETE RESTRICT,
  PRIMARY KEY (user_id, role_id)
);
CREATE TABLE auth.password_resets (
  token text PRIMARY KEY,
  user_id uuid NOT NULL REFERENCES auth.users (id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);
CREATE TABLE auth.audit_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  actor_id uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  action text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX audit_events_created_idx ON auth.audit_events (created_at);

-- catalog (18) ---------------------------------------------------------------
CREATE TABLE catalog.brands (
  id serial PRIMARY KEY,
  name text NOT NULL UNIQUE,
  website text
);
CREATE TABLE catalog.categories (
  id serial PRIMARY KEY,
  parent_id integer REFERENCES catalog.categories (id) ON DELETE SET NULL,
  slug text NOT NULL UNIQUE,
  name text NOT NULL,
  position smallint NOT NULL DEFAULT 0
);
CREATE TABLE catalog.products (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  brand_id integer REFERENCES catalog.brands (id) ON DELETE SET NULL,
  category_id integer REFERENCES catalog.categories (id) ON DELETE SET NULL,
  sku text NOT NULL UNIQUE,
  name text NOT NULL,
  description text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX products_category_idx ON catalog.products (category_id) WHERE is_active;
CREATE TABLE catalog.variants (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  product_id bigint NOT NULL REFERENCES catalog.products (id) ON DELETE CASCADE,
  sku text NOT NULL UNIQUE,
  options jsonb NOT NULL DEFAULT '{}',
  weight_grams integer
);
CREATE TABLE catalog.prices (
  variant_id bigint NOT NULL REFERENCES catalog.variants (id) ON DELETE CASCADE,
  currency char(3) NOT NULL,
  amount_cents bigint NOT NULL,
  valid_from timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (variant_id, currency, valid_from)
);
CREATE TABLE catalog.attributes (
  id serial PRIMARY KEY,
  code text NOT NULL UNIQUE,
  label text NOT NULL,
  kind text NOT NULL
);
CREATE TABLE catalog.attribute_values (
  product_id bigint NOT NULL REFERENCES catalog.products (id) ON DELETE CASCADE,
  attribute_id integer NOT NULL REFERENCES catalog.attributes (id) ON DELETE CASCADE,
  value text NOT NULL,
  PRIMARY KEY (product_id, attribute_id)
);
CREATE TABLE catalog.product_images (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  product_id bigint NOT NULL REFERENCES catalog.products (id) ON DELETE CASCADE,
  url text NOT NULL,
  alt text,
  position smallint NOT NULL DEFAULT 0
);
CREATE TABLE catalog.collections (
  id serial PRIMARY KEY,
  slug text NOT NULL UNIQUE,
  title text NOT NULL
);
CREATE TABLE catalog.collection_products (
  collection_id integer NOT NULL REFERENCES catalog.collections (id) ON DELETE CASCADE,
  product_id bigint NOT NULL REFERENCES catalog.products (id) ON DELETE CASCADE,
  position integer NOT NULL DEFAULT 0,
  PRIMARY KEY (collection_id, product_id)
);
CREATE TABLE catalog.suppliers (
  id serial PRIMARY KEY,
  name text NOT NULL,
  country char(2)
);
CREATE TABLE catalog.supplier_variants (
  supplier_id integer NOT NULL REFERENCES catalog.suppliers (id) ON DELETE CASCADE,
  variant_id bigint NOT NULL REFERENCES catalog.variants (id) ON DELETE CASCADE,
  supplier_sku text NOT NULL,
  cost_cents bigint,
  PRIMARY KEY (supplier_id, variant_id)
);
CREATE TABLE catalog.warehouses (
  id serial PRIMARY KEY,
  code text NOT NULL UNIQUE,
  city text
);
CREATE TABLE catalog.stock_levels (
  warehouse_id integer NOT NULL REFERENCES catalog.warehouses (id) ON DELETE CASCADE,
  variant_id bigint NOT NULL REFERENCES catalog.variants (id) ON DELETE CASCADE,
  on_hand integer NOT NULL DEFAULT 0,
  reserved integer NOT NULL DEFAULT 0,
  PRIMARY KEY (warehouse_id, variant_id)
);
CREATE TABLE catalog.reviews (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  product_id bigint NOT NULL REFERENCES catalog.products (id) ON DELETE CASCADE,
  author_id uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  rating smallint NOT NULL CHECK (rating BETWEEN 1 AND 5),
  body text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX reviews_product_idx ON catalog.reviews (product_id, created_at DESC);
CREATE TABLE catalog.tax_classes (
  id serial PRIMARY KEY,
  name text NOT NULL,
  rate numeric(5, 4) NOT NULL
);
CREATE TABLE catalog.product_tax (
  product_id bigint PRIMARY KEY REFERENCES catalog.products (id) ON DELETE CASCADE,
  tax_class_id integer NOT NULL REFERENCES catalog.tax_classes (id)
);
CREATE TABLE catalog.import_batches (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  source text NOT NULL,
  started_at timestamptz NOT NULL DEFAULT now(),
  finished_at timestamptz,
  rows_total integer
);

-- public (16) ----------------------------------------------------------------
CREATE TABLE public.customers (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id uuid UNIQUE REFERENCES auth.users (id) ON DELETE SET NULL,
  organisation_id uuid REFERENCES auth.organisations (id) ON DELETE SET NULL,
  email text NOT NULL,
  phone text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX customers_lower_email_idx ON public.customers (lower(email));
CREATE TABLE public.addresses (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  customer_id bigint NOT NULL REFERENCES public.customers (id) ON DELETE CASCADE,
  line1 text NOT NULL,
  line2 text,
  city text NOT NULL,
  postcode text,
  country char(2) NOT NULL
);
CREATE TABLE public.carts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id bigint REFERENCES public.customers (id) ON DELETE CASCADE,
  currency char(3) NOT NULL DEFAULT 'EUR',
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.cart_items (
  cart_id uuid NOT NULL REFERENCES public.carts (id) ON DELETE CASCADE,
  variant_id bigint NOT NULL REFERENCES catalog.variants (id) ON DELETE CASCADE,
  quantity integer NOT NULL DEFAULT 1,
  PRIMARY KEY (cart_id, variant_id)
);
CREATE TABLE public.orders (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  customer_id bigint NOT NULL REFERENCES public.customers (id) ON DELETE RESTRICT,
  shipping_address_id bigint REFERENCES public.addresses (id),
  billing_address_id bigint REFERENCES public.addresses (id),
  status text NOT NULL DEFAULT 'pending',
  total_cents bigint NOT NULL,
  currency char(3) NOT NULL,
  placed_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX orders_customer_placed_idx ON public.orders (customer_id, placed_at DESC);
CREATE TABLE public.order_items (
  order_id bigint NOT NULL REFERENCES public.orders (id) ON DELETE CASCADE,
  line_no smallint NOT NULL,
  variant_id bigint REFERENCES catalog.variants (id) ON DELETE SET NULL,
  quantity integer NOT NULL,
  unit_cents bigint NOT NULL,
  PRIMARY KEY (order_id, line_no)
);
CREATE TABLE public.shipments (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_id bigint NOT NULL REFERENCES public.orders (id) ON DELETE CASCADE,
  warehouse_id integer REFERENCES catalog.warehouses (id),
  carrier text,
  tracking_no text,
  shipped_at timestamptz
);
CREATE TABLE public.shipment_items (
  shipment_id bigint NOT NULL REFERENCES public.shipments (id) ON DELETE CASCADE,
  order_id bigint NOT NULL,
  line_no smallint NOT NULL,
  quantity integer NOT NULL,
  PRIMARY KEY (shipment_id, order_id, line_no),
  FOREIGN KEY (order_id, line_no) REFERENCES public.order_items (order_id, line_no) ON DELETE CASCADE
);
CREATE TABLE public.returns (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  order_id bigint NOT NULL REFERENCES public.orders (id),
  reason text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.return_items (
  return_id bigint NOT NULL REFERENCES public.returns (id) ON DELETE CASCADE,
  order_id bigint NOT NULL,
  line_no smallint NOT NULL,
  quantity integer NOT NULL,
  PRIMARY KEY (return_id, order_id, line_no),
  FOREIGN KEY (order_id, line_no) REFERENCES public.order_items (order_id, line_no)
);
CREATE TABLE public.wishlists (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  customer_id bigint NOT NULL REFERENCES public.customers (id) ON DELETE CASCADE,
  name text NOT NULL DEFAULT 'Wishlist'
);
CREATE TABLE public.wishlist_items (
  wishlist_id bigint NOT NULL REFERENCES public.wishlists (id) ON DELETE CASCADE,
  product_id bigint NOT NULL REFERENCES catalog.products (id) ON DELETE CASCADE,
  added_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (wishlist_id, product_id)
);
CREATE TABLE public.coupons (
  code text PRIMARY KEY,
  percent_off smallint,
  amount_off_cents bigint,
  valid_until timestamptz
);
CREATE TABLE public.order_coupons (
  order_id bigint NOT NULL REFERENCES public.orders (id) ON DELETE CASCADE,
  coupon_code text NOT NULL REFERENCES public.coupons (code),
  PRIMARY KEY (order_id, coupon_code)
);
CREATE TABLE public.newsletter_subscribers (
  email text PRIMARY KEY,
  confirmed_at timestamptz,
  topics text[] NOT NULL DEFAULT '{}'
);
CREATE TABLE public.settings (
  key text PRIMARY KEY,
  value jsonb NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- billing (15) ---------------------------------------------------------------
CREATE TABLE billing.accounts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL UNIQUE REFERENCES auth.organisations (id) ON DELETE CASCADE,
  provider_customer_id text UNIQUE,
  currency char(3) NOT NULL DEFAULT 'EUR'
);
CREATE TABLE billing.plans (
  id serial PRIMARY KEY,
  code text NOT NULL UNIQUE,
  name text NOT NULL,
  monthly_cents bigint NOT NULL,
  features text[] NOT NULL DEFAULT '{}'
);
CREATE TABLE billing.subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES billing.accounts (id) ON DELETE CASCADE,
  plan_id integer NOT NULL REFERENCES billing.plans (id),
  status text NOT NULL,
  current_period_end timestamptz,
  cancelled_at timestamptz
);
CREATE INDEX subscriptions_account_idx ON billing.subscriptions (account_id);
CREATE TABLE billing.invoices (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  account_id uuid NOT NULL REFERENCES billing.accounts (id) ON DELETE RESTRICT,
  subscription_id uuid REFERENCES billing.subscriptions (id) ON DELETE SET NULL,
  order_id bigint REFERENCES public.orders (id) ON DELETE SET NULL,
  number text NOT NULL UNIQUE,
  total_cents bigint NOT NULL,
  issued_at timestamptz NOT NULL DEFAULT now(),
  due_at timestamptz
);
CREATE TABLE billing.invoice_lines (
  invoice_id bigint NOT NULL REFERENCES billing.invoices (id) ON DELETE CASCADE,
  line_no smallint NOT NULL,
  description text NOT NULL,
  amount_cents bigint NOT NULL,
  tax_class_id integer REFERENCES catalog.tax_classes (id),
  PRIMARY KEY (invoice_id, line_no)
);
CREATE TABLE billing.payment_methods (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id uuid NOT NULL REFERENCES billing.accounts (id) ON DELETE CASCADE,
  kind text NOT NULL,
  last4 char(4),
  expires_on date
);
CREATE TABLE billing.payments (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  invoice_id bigint REFERENCES billing.invoices (id) ON DELETE SET NULL,
  order_id bigint REFERENCES public.orders (id) ON DELETE SET NULL,
  payment_method_id uuid REFERENCES billing.payment_methods (id) ON DELETE SET NULL,
  amount_cents bigint NOT NULL,
  status text NOT NULL,
  provider_ref text UNIQUE,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE billing.refunds (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  payment_id bigint NOT NULL REFERENCES billing.payments (id) ON DELETE CASCADE,
  return_id bigint REFERENCES public.returns (id) ON DELETE SET NULL,
  amount_cents bigint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE billing.credit_notes (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  invoice_id bigint NOT NULL REFERENCES billing.invoices (id) ON DELETE CASCADE,
  amount_cents bigint NOT NULL,
  reason text
);
CREATE TABLE billing.usage_records (
  id bigint GENERATED ALWAYS AS IDENTITY,
  subscription_id uuid NOT NULL REFERENCES billing.subscriptions (id) ON DELETE CASCADE,
  metric text NOT NULL,
  quantity bigint NOT NULL,
  recorded_at timestamptz NOT NULL,
  PRIMARY KEY (id, recorded_at)
) PARTITION BY RANGE (recorded_at);
CREATE TABLE billing.usage_records_2026 PARTITION OF billing.usage_records
  FOR VALUES FROM ('2026-01-01') TO ('2027-01-01');
CREATE TABLE billing.discounts (
  id serial PRIMARY KEY,
  subscription_id uuid NOT NULL REFERENCES billing.subscriptions (id) ON DELETE CASCADE,
  percent_off smallint NOT NULL,
  ends_at timestamptz
);
CREATE TABLE billing.tax_ids (
  account_id uuid NOT NULL REFERENCES billing.accounts (id) ON DELETE CASCADE,
  kind text NOT NULL,
  value text NOT NULL,
  PRIMARY KEY (account_id, kind)
);
CREATE TABLE billing.webhook_events (
  id text PRIMARY KEY,
  type text NOT NULL,
  payload jsonb NOT NULL,
  received_at timestamptz NOT NULL DEFAULT now(),
  processed_at timestamptz
);
CREATE TABLE billing.exchange_rates (
  base char(3) NOT NULL,
  quote char(3) NOT NULL,
  day date NOT NULL,
  rate numeric(12, 6) NOT NULL,
  PRIMARY KEY (base, quote, day)
);

-- content (15) ---------------------------------------------------------------
CREATE TABLE content.authors (
  id serial PRIMARY KEY,
  user_id uuid UNIQUE REFERENCES auth.users (id) ON DELETE SET NULL,
  display_name text NOT NULL,
  bio text
);
CREATE TABLE content.pages (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  parent_id bigint REFERENCES content.pages (id) ON DELETE CASCADE,
  slug text NOT NULL,
  title text NOT NULL,
  published_at timestamptz,
  UNIQUE (parent_id, slug)
);
CREATE TABLE content.page_revisions (
  page_id bigint NOT NULL REFERENCES content.pages (id) ON DELETE CASCADE,
  revision integer NOT NULL,
  author_id integer REFERENCES content.authors (id) ON DELETE SET NULL,
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (page_id, revision)
);
CREATE TABLE content.articles (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  author_id integer NOT NULL REFERENCES content.authors (id) ON DELETE RESTRICT,
  slug text NOT NULL UNIQUE,
  title text NOT NULL,
  summary text,
  body text NOT NULL,
  published_at timestamptz
);
CREATE INDEX articles_published_idx ON content.articles (published_at DESC);
CREATE TABLE content.tags (
  id serial PRIMARY KEY,
  name text NOT NULL UNIQUE
);
CREATE TABLE content.article_tags (
  article_id bigint NOT NULL REFERENCES content.articles (id) ON DELETE CASCADE,
  tag_id integer NOT NULL REFERENCES content.tags (id) ON DELETE CASCADE,
  PRIMARY KEY (article_id, tag_id)
);
CREATE TABLE content.article_products (
  article_id bigint NOT NULL REFERENCES content.articles (id) ON DELETE CASCADE,
  product_id bigint NOT NULL REFERENCES catalog.products (id) ON DELETE CASCADE,
  PRIMARY KEY (article_id, product_id)
);
CREATE TABLE content.media (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  uploaded_by uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  storage_key text NOT NULL UNIQUE,
  mime_type text NOT NULL,
  bytes bigint NOT NULL,
  width integer,
  height integer
);
CREATE TABLE content.article_media (
  article_id bigint NOT NULL REFERENCES content.articles (id) ON DELETE CASCADE,
  media_id uuid NOT NULL REFERENCES content.media (id) ON DELETE CASCADE,
  position smallint NOT NULL DEFAULT 0,
  PRIMARY KEY (article_id, media_id)
);
CREATE TABLE content.comments (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  article_id bigint NOT NULL REFERENCES content.articles (id) ON DELETE CASCADE,
  user_id uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  parent_id bigint REFERENCES content.comments (id) ON DELETE CASCADE,
  body text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE content.menus (
  id serial PRIMARY KEY,
  code text NOT NULL UNIQUE
);
CREATE TABLE content.menu_items (
  id serial PRIMARY KEY,
  menu_id integer NOT NULL REFERENCES content.menus (id) ON DELETE CASCADE,
  parent_id integer REFERENCES content.menu_items (id) ON DELETE CASCADE,
  page_id bigint REFERENCES content.pages (id) ON DELETE SET NULL,
  label text NOT NULL,
  position smallint NOT NULL DEFAULT 0
);
CREATE TABLE content.redirects (
  from_path text PRIMARY KEY,
  to_path text NOT NULL,
  status smallint NOT NULL DEFAULT 301
);
CREATE TABLE content.translations (
  locale varchar(10) NOT NULL,
  key text NOT NULL,
  value text NOT NULL,
  PRIMARY KEY (locale, key)
);
CREATE TABLE content.search_documents (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  article_id bigint REFERENCES content.articles (id) ON DELETE CASCADE,
  page_id bigint REFERENCES content.pages (id) ON DELETE CASCADE,
  tsv tsvector NOT NULL
);

-- ops (14) -------------------------------------------------------------------
CREATE TABLE ops.jobs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  queue text NOT NULL,
  payload jsonb NOT NULL,
  attempts smallint NOT NULL DEFAULT 0,
  run_at timestamptz NOT NULL DEFAULT now(),
  locked_by text,
  locked_at timestamptz
);
CREATE INDEX jobs_queue_run_idx ON ops.jobs (queue, run_at) WHERE locked_at IS NULL;
CREATE TABLE ops.job_failures (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  job_id bigint NOT NULL REFERENCES ops.jobs (id) ON DELETE CASCADE,
  error text NOT NULL,
  failed_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE ops.schedules (
  name text PRIMARY KEY,
  cron text NOT NULL,
  queue text NOT NULL,
  enabled boolean NOT NULL DEFAULT true
);
CREATE TABLE ops.schedule_runs (
  schedule_name text NOT NULL REFERENCES ops.schedules (name) ON DELETE CASCADE,
  started_at timestamptz NOT NULL,
  job_id bigint REFERENCES ops.jobs (id) ON DELETE SET NULL,
  PRIMARY KEY (schedule_name, started_at)
);
CREATE TABLE ops.feature_flags (
  key text PRIMARY KEY,
  enabled boolean NOT NULL DEFAULT false,
  rollout_percent smallint NOT NULL DEFAULT 0
);
CREATE TABLE ops.flag_overrides (
  flag_key text NOT NULL REFERENCES ops.feature_flags (key) ON DELETE CASCADE,
  organisation_id uuid NOT NULL REFERENCES auth.organisations (id) ON DELETE CASCADE,
  enabled boolean NOT NULL,
  PRIMARY KEY (flag_key, organisation_id)
);
CREATE TABLE ops.migrations (
  version text PRIMARY KEY,
  applied_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE ops.outbox (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  topic text NOT NULL,
  payload jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  published_at timestamptz
);
CREATE TABLE ops.webhook_endpoints (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organisation_id uuid NOT NULL REFERENCES auth.organisations (id) ON DELETE CASCADE,
  url text NOT NULL,
  secret text NOT NULL,
  events text[] NOT NULL
);
CREATE TABLE ops.webhook_deliveries (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  endpoint_id uuid NOT NULL REFERENCES ops.webhook_endpoints (id) ON DELETE CASCADE,
  outbox_id bigint REFERENCES ops.outbox (id) ON DELETE SET NULL,
  status_code smallint,
  attempted_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE ops.rate_limits (
  bucket text NOT NULL,
  window_start timestamptz NOT NULL,
  hits integer NOT NULL DEFAULT 0,
  PRIMARY KEY (bucket, window_start)
);
CREATE TABLE ops.exports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  requested_by uuid REFERENCES auth.users (id) ON DELETE SET NULL,
  kind text NOT NULL,
  storage_key text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE ops.import_errors (
  batch_id bigint NOT NULL REFERENCES catalog.import_batches (id) ON DELETE CASCADE,
  row_no integer NOT NULL,
  message text NOT NULL,
  PRIMARY KEY (batch_id, row_no)
);
CREATE TABLE ops.health_checks (
  name text NOT NULL,
  checked_at timestamptz NOT NULL DEFAULT now(),
  ok boolean NOT NULL,
  detail text,
  PRIMARY KEY (name, checked_at)
);
