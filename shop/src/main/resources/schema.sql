CREATE TABLE IF NOT EXISTS wallets (
    shopper_id text PRIMARY KEY,
    balance_cents bigint NOT NULL DEFAULT 0 CHECK (balance_cents >= 0)
);
CREATE TABLE IF NOT EXISTS top_ups (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    shopper_id text NOT NULL REFERENCES wallets,
    intent_key uuid NOT NULL,
    amount_cents bigint NOT NULL CHECK (amount_cents BETWEEN 1 AND 1000000),
    currency text NOT NULL DEFAULT 'USD' CHECK (currency = 'USD'),
    operator_id uuid UNIQUE,
    status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','confirmed','failed')),
    created_at timestamptz NOT NULL DEFAULT now(),
    finalized_at timestamptz,
    next_attempt_at timestamptz NOT NULL DEFAULT now(),
    registration_attempts integer NOT NULL DEFAULT 0,
    UNIQUE (shopper_id, intent_key)
);
CREATE INDEX IF NOT EXISTS due_registrations ON top_ups (next_attempt_at) WHERE operator_id IS NULL;
CREATE TABLE IF NOT EXISTS orders (
    id uuid PRIMARY KEY,
    shopper_id text NOT NULL REFERENCES wallets,
    price_cents bigint NOT NULL CHECK (price_cents > 0),
    status text NOT NULL DEFAULT 'unpaid' CHECK (status IN ('unpaid','paid')),
    created_at timestamptz NOT NULL DEFAULT now(),
    paid_at timestamptz
);
CREATE TABLE IF NOT EXISTS attempts (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    shopper_id text NOT NULL REFERENCES wallets,
    intent_key uuid NOT NULL,
    order_id uuid NOT NULL REFERENCES orders,
    outcome text NOT NULL CHECK (outcome IN ('paid','insufficient_funds','already_paid')),
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (shopper_id, intent_key)
);
CREATE TABLE IF NOT EXISTS runs (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    status text NOT NULL DEFAULT 'running'
        CHECK (status IN ('running','interrupted','completed','completed_with_issues','failed')),
    started_at timestamptz NOT NULL DEFAULT now(),
    finished_at timestamptz,
    scanned integer NOT NULL DEFAULT 0,
    duplicates integer NOT NULL DEFAULT 0,
    error_code text
);
CREATE TABLE IF NOT EXISTS entries (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    shopper_id text NOT NULL REFERENCES wallets,
    delta_cents bigint NOT NULL,
    top_up_id uuid UNIQUE REFERENCES top_ups,
    order_id uuid UNIQUE REFERENCES orders,
    source text NOT NULL CHECK (source IN ('notification','reconciliation','order')),
    run_id uuid REFERENCES runs,
    created_at timestamptz NOT NULL DEFAULT now(),
    CHECK ((top_up_id IS NOT NULL AND order_id IS NULL AND delta_cents > 0 AND source <> 'order')
        OR (top_up_id IS NULL AND order_id IS NOT NULL AND delta_cents < 0 AND source = 'order')),
    CHECK ((source = 'reconciliation') = (run_id IS NOT NULL))
);
CREATE OR REPLACE FUNCTION shop_reject_ledger_change() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
    RAISE EXCEPTION 'entries are append-only';
END
$$;
CREATE OR REPLACE TRIGGER shop_ledger_append_only BEFORE UPDATE OR DELETE OR TRUNCATE ON entries
    FOR EACH STATEMENT EXECUTE FUNCTION shop_reject_ledger_change();
CREATE TABLE IF NOT EXISTS discrepancies (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    run_id uuid REFERENCES runs,
    shop_ref text NOT NULL,
    payment_id text NOT NULL,
    reason text NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS scan_progress (
    singleton boolean PRIMARY KEY DEFAULT true CHECK (singleton),
    cursor_value bigint NOT NULL DEFAULT 0,
    upper_bound bigint NOT NULL CHECK (upper_bound >= 0),
    CHECK (cursor_value BETWEEN 0 AND upper_bound)
);
INSERT INTO wallets (shopper_id) VALUES ('shopper'),('other') ON CONFLICT DO NOTHING;
INSERT INTO orders (id, shopper_id, price_cents) VALUES
    ('00000000-0000-4000-8000-000000000001', 'shopper', 8000),
    ('00000000-0000-4000-8000-000000000002', 'shopper', 8000),
    ('00000000-0000-4000-8000-000000000003', 'other', 8000)
ON CONFLICT DO NOTHING;
