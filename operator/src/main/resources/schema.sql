CREATE TABLE IF NOT EXISTS operator_config (
    singleton boolean PRIMARY KEY CHECK (singleton),
    auto boolean NOT NULL DEFAULT true
);
INSERT INTO operator_config(singleton) VALUES(true) ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS operator_payments (
    sequence bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    shop_ref uuid UNIQUE NOT NULL,
    payment_id uuid UNIQUE NOT NULL,
    shopper_ref uuid NOT NULL,
    amount_cents bigint NOT NULL CHECK (amount_cents BETWEEN 1 AND 1000000),
    currency text NOT NULL CHECK (currency = 'USD'),
    status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'failed')),
    updated_at timestamptz NOT NULL DEFAULT now(),
    auto_at timestamptz,
    delivery text NOT NULL DEFAULT '' CHECK (delivery IN ('', 'immediate', 'withheld', 'dropped'))
);
CREATE INDEX IF NOT EXISTS operator_auto_due ON operator_payments(auto_at) WHERE auto_at IS NOT NULL;

CREATE TABLE IF NOT EXISTS operator_events (
    event_id uuid PRIMARY KEY,
    payment_id uuid NOT NULL REFERENCES operator_payments(payment_id),
    attempts integer NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 4),
    available_at timestamptz NOT NULL DEFAULT now(),
    lease_id uuid,
    state text NOT NULL CHECK (state IN ('queued', 'withheld', 'dropped', 'delivered', 'exhausted'))
);
CREATE INDEX IF NOT EXISTS operator_events_due ON operator_events(available_at) WHERE state = 'queued';
