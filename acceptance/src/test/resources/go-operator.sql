-- pg_dump of the operator database that the Go version (commit e15aed0) created and was killed in the middle of using.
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

SET default_tablespace = '';

SET default_table_access_method = heap;

CREATE TABLE public.operator_config (
    singleton boolean NOT NULL,
    auto boolean DEFAULT true NOT NULL,
    CONSTRAINT operator_config_singleton_check CHECK (singleton)
);

CREATE TABLE public.operator_events (
    event_id uuid NOT NULL,
    payment_id uuid NOT NULL,
    attempts integer DEFAULT 0 NOT NULL,
    available_at timestamp with time zone DEFAULT now() NOT NULL,
    lease_id uuid,
    state text NOT NULL,
    CONSTRAINT operator_events_attempts_check CHECK (((attempts >= 0) AND (attempts <= 4))),
    CONSTRAINT operator_events_state_check CHECK ((state = ANY (ARRAY['queued'::text, 'withheld'::text, 'dropped'::text, 'delivered'::text, 'exhausted'::text])))
);

CREATE TABLE public.operator_payments (
    sequence bigint NOT NULL,
    shop_ref uuid NOT NULL,
    payment_id uuid NOT NULL,
    shopper_ref uuid NOT NULL,
    amount_cents bigint NOT NULL,
    currency text NOT NULL,
    status text DEFAULT 'pending'::text NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    auto_at timestamp with time zone,
    delivery text DEFAULT ''::text NOT NULL,
    CONSTRAINT operator_payments_amount_cents_check CHECK (((amount_cents >= 1) AND (amount_cents <= 1000000))),
    CONSTRAINT operator_payments_currency_check CHECK ((currency = 'USD'::text)),
    CONSTRAINT operator_payments_delivery_check CHECK ((delivery = ANY (ARRAY[''::text, 'immediate'::text, 'withheld'::text, 'dropped'::text]))),
    CONSTRAINT operator_payments_status_check CHECK ((status = ANY (ARRAY['pending'::text, 'confirmed'::text, 'failed'::text])))
);

ALTER TABLE public.operator_payments ALTER COLUMN sequence ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME public.operator_payments_sequence_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

INSERT INTO public.operator_config VALUES (true, false);

INSERT INTO public.operator_events VALUES ('cc84c768-7ac2-4a43-9d78-49a1ecc2f756', 'b00fdec3-c003-4fa5-881b-7229d75013c0', 1, '2026-12-21 17:15:42.614614+00', NULL, 'delivered');
INSERT INTO public.operator_events VALUES ('c32be086-2124-47e5-9003-0b8a00a965c5', '31897d66-a3e3-46cf-81f6-820f4c40f1f2', 0, '2026-12-21 17:15:42.751128+00', NULL, 'withheld');
INSERT INTO public.operator_events VALUES ('8104feca-ad5d-4dc2-ba5a-a18514ecbca9', 'f0b46733-4b2a-4c2d-aeaf-3013cb34ef52', 1, '2026-12-21 17:15:43.250771+00', NULL, 'delivered');
INSERT INTO public.operator_events VALUES ('d28ed1d8-202d-4d60-8220-369d46740adb', '1bce9c14-d2c1-48bf-888e-1e9ba9117f2d', 0, '2026-12-21 17:15:44.402587+00', NULL, 'dropped');
INSERT INTO public.operator_events VALUES ('4c969c64-5bce-4d3d-8c5e-e2829256a9c2', 'e077b63e-6f26-47ae-9244-e62268d05cb1', 1, '2026-12-21 17:15:50.042814+00', 'ca059ac9-a8f7-4fb4-8404-85ac7433655b', 'queued');

INSERT INTO public.operator_payments OVERRIDING SYSTEM VALUE VALUES (1, '03b0733a-3690-41ed-b2a9-c034498a0c11', 'b00fdec3-c003-4fa5-881b-7229d75013c0', '00000000-0000-4000-8000-000000000101', 10000, 'USD', 'confirmed', '2026-12-21 17:15:42.585494+00', NULL, 'immediate');
INSERT INTO public.operator_payments OVERRIDING SYSTEM VALUE VALUES (2, '6dd02d0f-b4be-4c91-ae83-1f72177fcae9', '31897d66-a3e3-46cf-81f6-820f4c40f1f2', '00000000-0000-4000-8000-000000000101', 5000, 'USD', 'confirmed', '2026-12-21 17:15:42.751128+00', NULL, 'withheld');
INSERT INTO public.operator_payments OVERRIDING SYSTEM VALUE VALUES (3, 'c132f450-3b97-4a94-8f16-54456de73367', 'f0b46733-4b2a-4c2d-aeaf-3013cb34ef52', '00000000-0000-4000-8000-000000000101', 700, 'USD', 'failed', '2026-12-21 17:15:43.234669+00', NULL, 'immediate');
INSERT INTO public.operator_payments OVERRIDING SYSTEM VALUE VALUES (5, '524896d5-e0ae-4c7d-b13a-517a91a77a65', 'aaa09930-93c4-476e-bb02-995de964f3bb', '00000000-0000-4000-8000-000000000101', 400, 'USD', 'pending', '2026-12-21 17:15:43.861861+00', NULL, '');
INSERT INTO public.operator_payments OVERRIDING SYSTEM VALUE VALUES (4, 'd50f7b9c-22b9-49d5-a5b3-cee0eb3ad287', '1bce9c14-d2c1-48bf-888e-1e9ba9117f2d', '00000000-0000-4000-8000-000000000101', 300, 'USD', 'confirmed', '2026-12-21 17:15:44.402587+00', NULL, 'dropped');
INSERT INTO public.operator_payments OVERRIDING SYSTEM VALUE VALUES (6, 'f2749bff-94e7-4c36-b095-65ef41c3880c', 'e077b63e-6f26-47ae-9244-e62268d05cb1', '00000000-0000-4000-8000-000000000101', 450, 'USD', 'confirmed', '2026-12-21 17:15:45.027671+00', NULL, 'immediate');

SELECT pg_catalog.setval('public.operator_payments_sequence_seq', 6, true);

ALTER TABLE ONLY public.operator_config
    ADD CONSTRAINT operator_config_pkey PRIMARY KEY (singleton);

ALTER TABLE ONLY public.operator_events
    ADD CONSTRAINT operator_events_pkey PRIMARY KEY (event_id);

ALTER TABLE ONLY public.operator_payments
    ADD CONSTRAINT operator_payments_payment_id_key UNIQUE (payment_id);

ALTER TABLE ONLY public.operator_payments
    ADD CONSTRAINT operator_payments_pkey PRIMARY KEY (sequence);

ALTER TABLE ONLY public.operator_payments
    ADD CONSTRAINT operator_payments_shop_ref_key UNIQUE (shop_ref);

CREATE INDEX operator_auto_due ON public.operator_payments USING btree (auto_at) WHERE (auto_at IS NOT NULL);

CREATE INDEX operator_events_due ON public.operator_events USING btree (available_at) WHERE (state = 'queued'::text);

ALTER TABLE ONLY public.operator_events
    ADD CONSTRAINT operator_events_payment_id_fkey FOREIGN KEY (payment_id) REFERENCES public.operator_payments(payment_id);
