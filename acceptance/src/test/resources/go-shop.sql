-- pg_dump of the shop database that the Go version (commit e15aed0) created and was killed in the middle of using.
SET statement_timeout = 0;
SET lock_timeout = 0;
SET idle_in_transaction_session_timeout = 0;
SET transaction_timeout = 0;
SET client_encoding = 'UTF8';
SET standard_conforming_strings = on;
SELECT pg_catalog.set_config('search_path', '', false);
SET check_function_bodies = false;
SET xmloption = content;
SET client_min_messages = warning;
SET row_security = off;

CREATE FUNCTION public.shop_reject_ledger_change() RETURNS trigger
    LANGUAGE plpgsql
    AS $$
BEGIN
    RAISE EXCEPTION 'entries are append-only';
END
$$;

SET default_tablespace = '';

SET default_table_access_method = heap;

CREATE TABLE public.attempts (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    shopper_id text NOT NULL,
    intent_key uuid NOT NULL,
    order_id uuid NOT NULL,
    outcome text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT attempts_outcome_check CHECK ((outcome = ANY (ARRAY['paid'::text, 'insufficient_funds'::text, 'already_paid'::text])))
);

CREATE TABLE public.discrepancies (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    run_id uuid,
    shop_ref text NOT NULL,
    payment_id text NOT NULL,
    reason text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL
);

CREATE TABLE public.entries (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    shopper_id text NOT NULL,
    delta_cents bigint NOT NULL,
    top_up_id uuid,
    order_id uuid,
    source text NOT NULL,
    run_id uuid,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT entries_check CHECK ((((top_up_id IS NOT NULL) AND (order_id IS NULL) AND (delta_cents > 0) AND (source <> 'order'::text)) OR ((top_up_id IS NULL) AND (order_id IS NOT NULL) AND (delta_cents < 0) AND (source = 'order'::text)))),
    CONSTRAINT entries_check1 CHECK (((source = 'reconciliation'::text) = (run_id IS NOT NULL))),
    CONSTRAINT entries_source_check CHECK ((source = ANY (ARRAY['notification'::text, 'reconciliation'::text, 'order'::text])))
);

CREATE TABLE public.orders (
    id uuid NOT NULL,
    shopper_id text NOT NULL,
    price_cents bigint NOT NULL,
    status text DEFAULT 'unpaid'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    paid_at timestamp with time zone,
    CONSTRAINT orders_price_cents_check CHECK ((price_cents > 0)),
    CONSTRAINT orders_status_check CHECK ((status = ANY (ARRAY['unpaid'::text, 'paid'::text])))
);

CREATE TABLE public.runs (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    status text DEFAULT 'running'::text NOT NULL,
    started_at timestamp with time zone DEFAULT now() NOT NULL,
    finished_at timestamp with time zone,
    scanned integer DEFAULT 0 NOT NULL,
    duplicates integer DEFAULT 0 NOT NULL,
    error_code text,
    CONSTRAINT runs_status_check CHECK ((status = ANY (ARRAY['running'::text, 'interrupted'::text, 'completed'::text, 'completed_with_issues'::text, 'failed'::text])))
);

CREATE TABLE public.scan_progress (
    singleton boolean DEFAULT true NOT NULL,
    cursor_value bigint DEFAULT 0 NOT NULL,
    upper_bound bigint NOT NULL,
    CONSTRAINT scan_progress_check CHECK (((cursor_value >= 0) AND (cursor_value <= upper_bound))),
    CONSTRAINT scan_progress_singleton_check CHECK (singleton),
    CONSTRAINT scan_progress_upper_bound_check CHECK ((upper_bound >= 0))
);

CREATE TABLE public.top_ups (
    id uuid DEFAULT gen_random_uuid() NOT NULL,
    shopper_id text NOT NULL,
    intent_key uuid NOT NULL,
    amount_cents bigint NOT NULL,
    currency text DEFAULT 'USD'::text NOT NULL,
    operator_id uuid,
    status text DEFAULT 'pending'::text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    finalized_at timestamp with time zone,
    next_attempt_at timestamp with time zone DEFAULT now() NOT NULL,
    registration_attempts integer DEFAULT 0 NOT NULL,
    CONSTRAINT top_ups_amount_cents_check CHECK (((amount_cents >= 1) AND (amount_cents <= 1000000))),
    CONSTRAINT top_ups_currency_check CHECK ((currency = 'USD'::text)),
    CONSTRAINT top_ups_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'confirmed'::text, 'failed'::text])))
);

CREATE TABLE public.wallets (
    shopper_id text NOT NULL,
    balance_cents bigint DEFAULT 0 NOT NULL,
    CONSTRAINT wallets_balance_cents_check CHECK ((balance_cents >= 0))
);

INSERT INTO public.attempts VALUES ('660c959c-9f34-480b-ba32-a39473d40d6e', 'shopper', '00000000-0000-4000-9000-000000000101', '00000000-0000-4000-8000-000000000001', 'paid', '2026-12-21 17:15:43.272673+00');
INSERT INTO public.attempts VALUES ('657f577d-4b0f-4260-8711-d4df37297df3', 'shopper', '00000000-0000-4000-9000-000000000102', '00000000-0000-4000-8000-000000000001', 'already_paid', '2026-12-21 17:15:43.279817+00');
INSERT INTO public.attempts VALUES ('c1ede365-3768-4c9c-844a-4199ba0f7349', 'shopper', '00000000-0000-4000-9000-000000000103', '00000000-0000-4000-8000-000000000002', 'insufficient_funds', '2026-12-21 17:15:43.285898+00');

INSERT INTO public.discrepancies VALUES ('6c93a84b-f8ba-4eb0-9406-de6e908b6d8c', NULL, '03b0733a-3690-41ed-b2a9-c034498a0c11', 'b00fdec3-c003-4fa5-881b-7229d75013c0', 'amount_mismatch', '2026-12-21 17:15:43.813251+00');

INSERT INTO public.entries VALUES ('b285c975-3d95-4f1e-983e-620257f3f3f6', 'shopper', 10000, '03b0733a-3690-41ed-b2a9-c034498a0c11', NULL, 'notification', NULL, '2026-12-21 17:15:42.607692+00');
INSERT INTO public.entries VALUES ('df197f0d-ff06-4b25-9a0a-6a9ad6ae794d', 'shopper', 5000, '6dd02d0f-b4be-4c91-ae83-1f72177fcae9', NULL, 'reconciliation', 'fdc48937-ce2b-4ad5-9153-3d4ba0fb8a80', '2026-12-21 17:15:42.81505+00');
INSERT INTO public.entries VALUES ('6d279099-f328-4cf0-9e01-73f7b271a387', 'shopper', -8000, NULL, '00000000-0000-4000-8000-000000000001', 'order', NULL, '2026-12-21 17:15:43.270853+00');

INSERT INTO public.orders VALUES ('00000000-0000-4000-8000-000000000002', 'shopper', 8000, 'unpaid', '2026-12-21 17:15:42.311694+00', NULL);
INSERT INTO public.orders VALUES ('00000000-0000-4000-8000-000000000003', 'other', 8000, 'unpaid', '2026-12-21 17:15:42.311694+00', NULL);
INSERT INTO public.orders VALUES ('00000000-0000-4000-8000-000000000001', 'shopper', 8000, 'paid', '2026-12-21 17:15:42.311694+00', '2026-12-21 17:15:43.272029+00');

INSERT INTO public.runs VALUES ('fdc48937-ce2b-4ad5-9153-3d4ba0fb8a80', 'completed', '2026-12-21 17:15:42.7713+00', '2026-12-21 17:15:42.826178+00', 2, 1, NULL);
INSERT INTO public.runs VALUES ('1b662a62-c85b-4bae-af8b-bd3a184c84a5', 'running', '2026-12-21 17:15:44.409676+00', NULL, 3, 3, NULL);

INSERT INTO public.scan_progress VALUES (true, 3, 6);

INSERT INTO public.top_ups VALUES ('03b0733a-3690-41ed-b2a9-c034498a0c11', 'shopper', '00000000-0000-4000-9000-000000000001', 10000, 'USD', 'b00fdec3-c003-4fa5-881b-7229d75013c0', 'confirmed', '2026-12-21 17:15:42.528791+00', '2026-12-21 17:15:42.610673+00', '2026-12-21 17:15:45.531157+00', 0);
INSERT INTO public.top_ups VALUES ('6dd02d0f-b4be-4c91-ae83-1f72177fcae9', 'shopper', '00000000-0000-4000-9000-000000000002', 5000, 'USD', '31897d66-a3e3-46cf-81f6-820f4c40f1f2', 'confirmed', '2026-12-21 17:15:42.719291+00', '2026-12-21 17:15:42.817225+00', '2026-12-21 17:15:45.720164+00', 0);
INSERT INTO public.top_ups VALUES ('c132f450-3b97-4a94-8f16-54456de73367', 'shopper', '00000000-0000-4000-9000-000000000003', 700, 'USD', 'f0b46733-4b2a-4c2d-aeaf-3013cb34ef52', 'failed', '2026-12-21 17:15:43.202509+00', '2026-12-21 17:15:43.246869+00', '2026-12-21 17:15:46.203178+00', 0);
INSERT INTO public.top_ups VALUES ('d50f7b9c-22b9-49d5-a5b3-cee0eb3ad287', 'shopper', '00000000-0000-4000-9000-000000000004', 300, 'USD', '1bce9c14-d2c1-48bf-888e-1e9ba9117f2d', 'pending', '2026-12-21 17:15:43.820546+00', NULL, '2026-12-21 17:15:46.820919+00', 0);
INSERT INTO public.top_ups VALUES ('524896d5-e0ae-4c7d-b13a-517a91a77a65', 'shopper', '00000000-0000-4000-9000-000000000005', 400, 'USD', 'aaa09930-93c4-476e-bb02-995de964f3bb', 'pending', '2026-12-21 17:15:43.849857+00', NULL, '2026-12-21 17:15:46.850165+00', 0);
INSERT INTO public.top_ups VALUES ('f2749bff-94e7-4c36-b095-65ef41c3880c', 'shopper', '00000000-0000-4000-9000-000000000006', 450, 'USD', 'e077b63e-6f26-47ae-9244-e62268d05cb1', 'pending', '2026-12-21 17:15:43.871469+00', NULL, '2026-12-21 17:15:46.871768+00', 0);
INSERT INTO public.top_ups VALUES ('ec9f1aa9-c497-41e9-833e-777eb3bc69b4', 'shopper', '00000000-0000-4000-9000-000000000007', 900, 'USD', NULL, 'pending', '2026-12-21 17:15:43.890169+00', NULL, '2026-12-21 17:15:46.890459+00', 0);

INSERT INTO public.wallets VALUES ('other', 0);
INSERT INTO public.wallets VALUES ('shopper', 7000);

ALTER TABLE ONLY public.attempts
    ADD CONSTRAINT attempts_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.attempts
    ADD CONSTRAINT attempts_shopper_id_intent_key_key UNIQUE (shopper_id, intent_key);

ALTER TABLE ONLY public.discrepancies
    ADD CONSTRAINT discrepancies_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.entries
    ADD CONSTRAINT entries_order_id_key UNIQUE (order_id);

ALTER TABLE ONLY public.entries
    ADD CONSTRAINT entries_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.entries
    ADD CONSTRAINT entries_top_up_id_key UNIQUE (top_up_id);

ALTER TABLE ONLY public.orders
    ADD CONSTRAINT orders_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.runs
    ADD CONSTRAINT runs_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.scan_progress
    ADD CONSTRAINT scan_progress_pkey PRIMARY KEY (singleton);

ALTER TABLE ONLY public.top_ups
    ADD CONSTRAINT top_ups_operator_id_key UNIQUE (operator_id);

ALTER TABLE ONLY public.top_ups
    ADD CONSTRAINT top_ups_pkey PRIMARY KEY (id);

ALTER TABLE ONLY public.top_ups
    ADD CONSTRAINT top_ups_shopper_id_intent_key_key UNIQUE (shopper_id, intent_key);

ALTER TABLE ONLY public.wallets
    ADD CONSTRAINT wallets_pkey PRIMARY KEY (shopper_id);

CREATE INDEX due_registrations ON public.top_ups USING btree (next_attempt_at) WHERE (operator_id IS NULL);

CREATE TRIGGER shop_ledger_append_only BEFORE DELETE OR UPDATE OR TRUNCATE ON public.entries FOR EACH STATEMENT EXECUTE FUNCTION public.shop_reject_ledger_change();

ALTER TABLE ONLY public.attempts
    ADD CONSTRAINT attempts_order_id_fkey FOREIGN KEY (order_id) REFERENCES public.orders(id);

ALTER TABLE ONLY public.attempts
    ADD CONSTRAINT attempts_shopper_id_fkey FOREIGN KEY (shopper_id) REFERENCES public.wallets(shopper_id);

ALTER TABLE ONLY public.discrepancies
    ADD CONSTRAINT discrepancies_run_id_fkey FOREIGN KEY (run_id) REFERENCES public.runs(id);

ALTER TABLE ONLY public.entries
    ADD CONSTRAINT entries_order_id_fkey FOREIGN KEY (order_id) REFERENCES public.orders(id);

ALTER TABLE ONLY public.entries
    ADD CONSTRAINT entries_run_id_fkey FOREIGN KEY (run_id) REFERENCES public.runs(id);

ALTER TABLE ONLY public.entries
    ADD CONSTRAINT entries_shopper_id_fkey FOREIGN KEY (shopper_id) REFERENCES public.wallets(shopper_id);

ALTER TABLE ONLY public.entries
    ADD CONSTRAINT entries_top_up_id_fkey FOREIGN KEY (top_up_id) REFERENCES public.top_ups(id);

ALTER TABLE ONLY public.orders
    ADD CONSTRAINT orders_shopper_id_fkey FOREIGN KEY (shopper_id) REFERENCES public.wallets(shopper_id);

ALTER TABLE ONLY public.top_ups
    ADD CONSTRAINT top_ups_shopper_id_fkey FOREIGN KEY (shopper_id) REFERENCES public.wallets(shopper_id);
