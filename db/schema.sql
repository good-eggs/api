-- The tables this service reads, as the platform's own repository migrates them. A snapshot for this repository's
-- tests only: this service never migrates anything. Do not edit by hand: a maintainer refreshes it with
-- `pnpm schema:pull` (README, "The database snapshot").
CREATE SCHEMA app;

SET statement_timeout = 0;

SET lock_timeout = 0;

SET idle_in_transaction_session_timeout = 0;

SET client_encoding = 'UTF8';

SET standard_conforming_strings = on;

SELECT pg_catalog.set_config('search_path', '', false);

SET check_function_bodies = false;

SET xmloption = content;

SET client_min_messages = warning;

SET row_security = off;

SET default_tablespace = '';

SET default_table_access_method = heap;

CREATE TABLE app.attendance (
    id integer NOT NULL,
    tenant_id text NOT NULL,
    person_id integer NOT NULL,
    internal_event_id integer,
    public_event_payload_id integer,
    status text DEFAULT 'invited'::text NOT NULL,
    note text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    checked_in_at timestamp with time zone,
    checked_in_by_user_id text,
    CONSTRAINT attendance_one_event CHECK (((internal_event_id IS NULL) <> (public_event_payload_id IS NULL))),
    CONSTRAINT attendance_status_valid CHECK ((status = ANY (ARRAY['invited'::text, 'attended'::text, 'noShow'::text, 'cancelled'::text])))
);

ALTER TABLE ONLY app.attendance FORCE ROW LEVEL SECURITY;

ALTER TABLE app.attendance ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME app.attendance_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE app.audit_log (
    id bigint NOT NULL,
    tenant_id text NOT NULL,
    at timestamp with time zone DEFAULT now() NOT NULL,
    actor_user_id text,
    action text NOT NULL,
    entity_type text,
    entity_id text,
    fields text[] DEFAULT '{}'::text[] NOT NULL,
    meta jsonb DEFAULT '{}'::jsonb NOT NULL
);

ALTER TABLE app.audit_log ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME app.audit_log_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE app.case_pathways (
    id integer NOT NULL,
    tenant_id text NOT NULL,
    name text NOT NULL,
    sort_order integer DEFAULT 0 NOT NULL,
    archived_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL
);

ALTER TABLE ONLY app.case_pathways FORCE ROW LEVEL SECURITY;

ALTER TABLE app.case_pathways ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME app.case_pathways_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE app.cases (
    id integer NOT NULL,
    tenant_id text NOT NULL,
    person_id integer NOT NULL,
    case_worker_user_id text,
    pathway_id integer NOT NULL,
    concern text DEFAULT 'low'::text NOT NULL,
    status text DEFAULT 'open'::text NOT NULL,
    outcome text,
    start_date date NOT NULL,
    end_date date,
    referral_partner_id integer,
    summary text,
    created_by_user_id text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT cases_concern_valid CHECK ((concern = ANY (ARRAY['low'::text, 'medium'::text, 'high'::text]))),
    CONSTRAINT cases_end_after_start CHECK (((end_date IS NULL) OR (end_date >= start_date))),
    CONSTRAINT cases_status_valid CHECK ((status = ANY (ARRAY['open'::text, 'onHold'::text, 'closed'::text])))
);

ALTER TABLE ONLY app.cases FORCE ROW LEVEL SECURITY;

ALTER TABLE app.cases ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME app.cases_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE app.directory_organisations (
    id integer NOT NULL,
    tenant_id text NOT NULL,
    name text NOT NULL,
    logo_id integer,
    website text,
    show_on_website boolean DEFAULT true NOT NULL,
    list_in_directory boolean DEFAULT false NOT NULL,
    description text,
    locality text DEFAULT 'local'::text NOT NULL,
    crm_relationships text[] DEFAULT '{}'::text[] NOT NULL,
    crm_internal_notes text,
    created_by_user_id text,
    updated_by_user_id text,
    copied_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT directory_organisations_crm_relationships_valid CHECK ((crm_relationships <@ ARRAY['donor'::text, 'corporatePartner'::text, 'referralPartner'::text, 'foodbank'::text, 'funder'::text])),
    CONSTRAINT directory_organisations_locality_valid CHECK ((locality = ANY (ARRAY['local'::text, 'national'::text, 'both'::text])))
);

ALTER TABLE ONLY app.directory_organisations FORCE ROW LEVEL SECURITY;

ALTER TABLE app.directory_organisations ALTER COLUMN id ADD GENERATED BY DEFAULT AS IDENTITY (
    SEQUENCE NAME app.directory_organisations_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE app.donations (
    id integer NOT NULL,
    tenant_id text NOT NULL,
    donor_person_id integer,
    donor_organisation_payload_id integer,
    amount_pence integer NOT NULL,
    currency text DEFAULT 'GBP'::text NOT NULL,
    date date NOT NULL,
    type text DEFAULT 'cash'::text NOT NULL,
    gift_aid boolean DEFAULT false NOT NULL,
    notes text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    programme_id integer,
    source text DEFAULT 'manual'::text NOT NULL,
    stripe_payment_intent_id text,
    stripe_subscription_id text,
    gift_aid_declaration_id integer,
    refunded_at timestamp with time zone,
    stripe_account_id text,
    CONSTRAINT donations_amount_positive CHECK ((amount_pence > 0)),
    CONSTRAINT donations_currency_valid CHECK ((currency = 'GBP'::text)),
    CONSTRAINT donations_one_donor CHECK (((donor_person_id IS NULL) <> (donor_organisation_payload_id IS NULL))),
    CONSTRAINT donations_online_gift_aid_declared CHECK ((NOT (gift_aid AND (source = 'online'::text) AND (gift_aid_declaration_id IS NULL)))),
    CONSTRAINT donations_source_valid CHECK ((source = ANY (ARRAY['manual'::text, 'online'::text]))),
    CONSTRAINT donations_type_valid CHECK ((type = ANY (ARRAY['cash'::text, 'goods'::text, 'inKind'::text])))
);

ALTER TABLE ONLY app.donations FORCE ROW LEVEL SECURITY;

ALTER TABLE app.donations ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME app.donations_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE app.internal_events (
    id integer NOT NULL,
    tenant_id text NOT NULL,
    title text NOT NULL,
    starts_at timestamp with time zone NOT NULL,
    ends_at timestamp with time zone NOT NULL,
    kind text DEFAULT 'meeting'::text NOT NULL,
    location text,
    notes text,
    owner_user_id text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT internal_events_end_after_start CHECK ((ends_at >= starts_at)),
    CONSTRAINT internal_events_kind_valid CHECK ((kind = ANY (ARRAY['meeting'::text, 'homeVisit'::text, 'training'::text, 'appointment'::text, 'distribution'::text, 'other'::text])))
);

ALTER TABLE ONLY app.internal_events FORCE ROW LEVEL SECURITY;

ALTER TABLE app.internal_events ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME app.internal_events_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE app.partners (
    id integer NOT NULL,
    tenant_id text NOT NULL,
    name text NOT NULL,
    contact_name text,
    email text,
    phone text,
    website text,
    address text,
    notes text,
    directory_organisation_payload_id integer,
    archived_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    email_source text,
    incorporated boolean DEFAULT false NOT NULL,
    CONSTRAINT partners_email_lower_case CHECK ((email = lower(email)))
);

ALTER TABLE ONLY app.partners FORCE ROW LEVEL SECURITY;

ALTER TABLE app.partners ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME app.partners_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE app.people (
    id integer NOT NULL,
    tenant_id text NOT NULL,
    first_name text NOT NULL,
    last_name text,
    full_name text NOT NULL,
    email text,
    phone text,
    postcode text,
    area text,
    preferred_contact text,
    roles text[] DEFAULT '{}'::text[] NOT NULL,
    owner_user_id text,
    erased_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    gender text,
    ethnicity text,
    date_of_birth date,
    CONSTRAINT people_area_valid CHECK ((area = ANY (ARRAY['brighton-hove'::text, 'adur'::text, 'arun'::text, 'chichester'::text, 'crawley'::text, 'horsham'::text, 'mid-sussex'::text, 'worthing'::text, 'eastbourne'::text, 'hastings'::text, 'lewes'::text, 'rother'::text, 'wealden'::text, 'outside'::text]))),
    CONSTRAINT people_date_of_birth_valid CHECK ((date_of_birth >= '1900-01-01'::date)),
    CONSTRAINT people_email_lower_case CHECK ((email = lower(email))),
    CONSTRAINT people_ethnicity_valid CHECK ((ethnicity = ANY (ARRAY['asianBangladeshi'::text, 'asianChinese'::text, 'asianIndian'::text, 'asianPakistani'::text, 'asianOther'::text, 'blackAfrican'::text, 'blackCaribbean'::text, 'blackOther'::text, 'mixedWhiteAsian'::text, 'mixedWhiteBlackAfrican'::text, 'mixedWhiteBlackCaribbean'::text, 'mixedOther'::text, 'whiteBritish'::text, 'whiteIrish'::text, 'whiteGypsyTraveller'::text, 'whiteRoma'::text, 'whiteOther'::text, 'arab'::text, 'otherEthnicGroup'::text, 'preferNotToSay'::text]))),
    CONSTRAINT people_gender_valid CHECK ((gender = ANY (ARRAY['female'::text, 'male'::text, 'nonBinary'::text, 'other'::text, 'preferNotToSay'::text]))),
    CONSTRAINT people_preferred_contact_valid CHECK ((preferred_contact = ANY (ARRAY['email'::text, 'phone'::text, 'text'::text]))),
    CONSTRAINT people_roles_valid CHECK ((roles <@ ARRAY['family'::text, 'volunteer'::text, 'donor'::text, 'partnerContact'::text]))
);

ALTER TABLE ONLY app.people FORCE ROW LEVEL SECURITY;

ALTER TABLE app.people ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME app.people_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE app.person_consents (
    id integer NOT NULL,
    tenant_id text NOT NULL,
    person_id integer NOT NULL,
    type text NOT NULL,
    given boolean DEFAULT true NOT NULL,
    date timestamp with time zone NOT NULL,
    source text,
    wording text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT person_consents_type_valid CHECK ((type = ANY (ARRAY['storeDetails'::text, 'contact'::text, 'photos'::text, 'newsletter'::text])))
);

ALTER TABLE ONLY app.person_consents FORCE ROW LEVEL SECURITY;

ALTER TABLE app.person_consents ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME app.person_consents_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE app.tenant_api_tokens (
    id integer NOT NULL,
    tenant_id text NOT NULL,
    user_id text NOT NULL,
    name text NOT NULL,
    token_hash text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    expires_at timestamp with time zone NOT NULL,
    last_used_at timestamp with time zone,
    revoked_at timestamp with time zone,
    scopes text[] DEFAULT '{people}'::text[] NOT NULL,
    CONSTRAINT tenant_api_tokens_name_length CHECK (((char_length(name) >= 1) AND (char_length(name) <= 60))),
    CONSTRAINT tenant_api_tokens_not_platform CHECK ((tenant_id <> 'platform'::text)),
    CONSTRAINT tenant_api_tokens_scopes_some CHECK ((cardinality(scopes) > 0)),
    CONSTRAINT tenant_api_tokens_scopes_valid CHECK ((scopes <@ ARRAY['people'::text, 'fundraising'::text, 'activities'::text, 'casework'::text, 'organisations'::text, 'organisations:write'::text]))
);

ALTER TABLE ONLY app.tenant_api_tokens FORCE ROW LEVEL SECURITY;

ALTER TABLE app.tenant_api_tokens ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME app.tenant_api_tokens_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

CREATE TABLE app.tenant_billing (
    tenant_id text NOT NULL,
    price_pence integer,
    livemode boolean DEFAULT false NOT NULL,
    stripe_customer_id text,
    stripe_subscription_id text,
    status text DEFAULT 'none'::text NOT NULL,
    current_period_end timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    billing_exempt boolean DEFAULT false NOT NULL,
    cancelled_unpaid boolean DEFAULT false NOT NULL,
    hold_since timestamp with time zone,
    hold_waived_at timestamp with time zone,
    discount_percent integer DEFAULT 0 NOT NULL,
    referred_by text,
    referred_at timestamp with time zone,
    referral_rewarded_at timestamp with time zone,
    referral_months_owed integer DEFAULT 0 NOT NULL,
    referral_percent integer,
    first_subscribed_at timestamp with time zone,
    CONSTRAINT tenant_billing_discount_valid CHECK (((discount_percent >= 0) AND (discount_percent <= 100))),
    CONSTRAINT tenant_billing_price_valid CHECK (((price_pence IS NULL) OR ((price_pence >= 30) AND (price_pence <= 1000000)))),
    CONSTRAINT tenant_billing_referral_owed_valid CHECK ((referral_months_owed >= 0)),
    CONSTRAINT tenant_billing_referral_percent_valid CHECK (((referral_percent IS NULL) OR ((referral_percent >= 1) AND (referral_percent <= 100)))),
    CONSTRAINT tenant_billing_referral_run_consistent CHECK (((referral_months_owed = 0) = (referral_percent IS NULL))),
    CONSTRAINT tenant_billing_referred_by_not_self CHECK (((referred_by IS NULL) OR (referred_by <> tenant_id))),
    CONSTRAINT tenant_billing_status_valid CHECK ((status = ANY (ARRAY['none'::text, 'active'::text, 'past_due'::text, 'unpaid'::text, 'cancelled'::text])))
);

CREATE TABLE app.tenant_domains (
    hostname text NOT NULL,
    tenant_id text NOT NULL,
    kind text NOT NULL,
    is_primary boolean DEFAULT false NOT NULL,
    verified_at timestamp with time zone,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    CONSTRAINT tenant_domains_hostname_valid CHECK ((hostname ~ '^[a-z0-9.-]+$'::text)),
    CONSTRAINT tenant_domains_kind_valid CHECK ((kind = ANY (ARRAY['platform'::text, 'custom'::text])))
);

CREATE TABLE app.tenant_settings (
    tenant_id text NOT NULL,
    name text NOT NULL,
    short_name text NOT NULL,
    strapline text DEFAULT ''::text NOT NULL,
    description text DEFAULT ''::text NOT NULL,
    area_wording text DEFAULT ''::text NOT NULL,
    logo_media_id integer,
    favicon_media_id integer,
    theme jsonb NOT NULL,
    email_from_name text NOT NULL,
    reply_to text,
    staff_notification_email text,
    charity_number text DEFAULT ''::text NOT NULL,
    address text DEFAULT ''::text NOT NULL,
    updated_by_user_id text,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    quick_exit_enabled boolean DEFAULT false NOT NULL,
    quick_exit_warning boolean DEFAULT true NOT NULL,
    quick_exit_url text DEFAULT 'https://www.google.co.uk/'::text NOT NULL,
    quick_exit_safety_url text DEFAULT ''::text NOT NULL,
    analytics_tag_id text DEFAULT ''::text NOT NULL,
    quick_exit_label text DEFAULT 'Quick exit'::text NOT NULL,
    text_size_button boolean DEFAULT false NOT NULL,
    chat_enabled boolean DEFAULT false NOT NULL,
    welcome_completed_at timestamp with time zone DEFAULT now(),
    share_image_media_id integer,
    features_off text[] DEFAULT '{}'::text[] NOT NULL,
    CONSTRAINT tenant_settings_analytics_tag_id_valid CHECK ((analytics_tag_id ~ '^((GTM|G)-[A-Z0-9]{4,12})?$'::text))
);

ALTER TABLE ONLY app.tenant_settings FORCE ROW LEVEL SECURITY;

CREATE TABLE app.tenants (
    id text NOT NULL,
    slug text NOT NULL,
    name text NOT NULL,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    status text DEFAULT 'active'::text NOT NULL,
    created_by_user_id text,
    demo boolean DEFAULT false NOT NULL,
    renamed_to text,
    origin text DEFAULT 'operator'::text NOT NULL,
    CONSTRAINT tenants_origin_valid CHECK ((origin = ANY (ARRAY['operator'::text, 'signup'::text]))),
    CONSTRAINT tenants_status_valid CHECK ((status = ANY (ARRAY['active'::text, 'suspended'::text])))
);

CREATE TABLE app.users (
    id text NOT NULL,
    tenant_id text NOT NULL,
    name text NOT NULL,
    email text NOT NULL,
    email_verified boolean DEFAULT false NOT NULL,
    image text,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    two_factor_enabled boolean DEFAULT false,
    roles text[] DEFAULT '{}'::text[] NOT NULL,
    active boolean DEFAULT true NOT NULL,
    failed_logins integer DEFAULT 0 NOT NULL,
    locked_until timestamp with time zone,
    payload_user_id integer,
    last_sign_in_at timestamp with time zone,
    two_factor_first_enabled_at timestamp with time zone,
    person_id integer,
    platform_operator boolean DEFAULT false NOT NULL,
    demo_user boolean DEFAULT false NOT NULL,
    is_admin boolean DEFAULT false NOT NULL,
    task_reminders boolean DEFAULT true NOT NULL,
    CONSTRAINT users_email_lower_case CHECK ((email = lower(email)))
);

CREATE TABLE app.volunteers (
    id integer NOT NULL,
    tenant_id text NOT NULL,
    person_id integer NOT NULL,
    status text DEFAULT 'applied'::text NOT NULL,
    skills text[] DEFAULT '{}'::text[] NOT NULL,
    availability text,
    dbs_status text DEFAULT 'none'::text NOT NULL,
    dbs_expiry date,
    created_at timestamp with time zone DEFAULT now() NOT NULL,
    updated_at timestamp with time zone DEFAULT now() NOT NULL,
    "position" text,
    show_on_website boolean DEFAULT false NOT NULL,
    public_name text,
    public_role text,
    public_photo_id integer,
    public_education text,
    public_bio jsonb DEFAULT '[]'::jsonb NOT NULL,
    public_sort_order integer DEFAULT 0 NOT NULL,
    team_member_id integer,
    CONSTRAINT volunteers_dbs_status_valid CHECK ((dbs_status = ANY (ARRAY['none'::text, 'applied'::text, 'clear'::text, 'expired'::text]))),
    CONSTRAINT volunteers_position_valid CHECK (("position" = ANY (ARRAY['trustee'::text, 'coordinator'::text, 'helper'::text]))),
    CONSTRAINT volunteers_public_name_when_shown CHECK (((NOT show_on_website) OR (COALESCE(btrim(public_name), ''::text) <> ''::text))),
    CONSTRAINT volunteers_status_valid CHECK ((status = ANY (ARRAY['applied'::text, 'checked'::text, 'active'::text, 'paused'::text, 'left'::text])))
);

ALTER TABLE ONLY app.volunteers FORCE ROW LEVEL SECURITY;

ALTER TABLE app.volunteers ALTER COLUMN id ADD GENERATED ALWAYS AS IDENTITY (
    SEQUENCE NAME app.volunteers_id_seq
    START WITH 1
    INCREMENT BY 1
    NO MINVALUE
    NO MAXVALUE
    CACHE 1
);

ALTER TABLE ONLY app.attendance
    ADD CONSTRAINT attendance_pkey PRIMARY KEY (id);

ALTER TABLE ONLY app.audit_log
    ADD CONSTRAINT audit_log_pkey PRIMARY KEY (id);

ALTER TABLE ONLY app.case_pathways
    ADD CONSTRAINT case_pathways_pkey PRIMARY KEY (id);

ALTER TABLE ONLY app.cases
    ADD CONSTRAINT cases_pkey PRIMARY KEY (id);

ALTER TABLE ONLY app.directory_organisations
    ADD CONSTRAINT directory_organisations_pkey PRIMARY KEY (id);

ALTER TABLE ONLY app.donations
    ADD CONSTRAINT donations_pkey PRIMARY KEY (id);

ALTER TABLE ONLY app.internal_events
    ADD CONSTRAINT internal_events_pkey PRIMARY KEY (id);

ALTER TABLE ONLY app.partners
    ADD CONSTRAINT partners_pkey PRIMARY KEY (id);

ALTER TABLE ONLY app.people
    ADD CONSTRAINT people_pkey PRIMARY KEY (id);

ALTER TABLE ONLY app.person_consents
    ADD CONSTRAINT person_consents_pkey PRIMARY KEY (id);

ALTER TABLE ONLY app.tenant_api_tokens
    ADD CONSTRAINT tenant_api_tokens_pkey PRIMARY KEY (id);

ALTER TABLE ONLY app.tenant_api_tokens
    ADD CONSTRAINT tenant_api_tokens_token_hash_unique UNIQUE (token_hash);

ALTER TABLE ONLY app.tenant_billing
    ADD CONSTRAINT tenant_billing_pkey PRIMARY KEY (tenant_id);

ALTER TABLE ONLY app.tenant_domains
    ADD CONSTRAINT tenant_domains_pkey PRIMARY KEY (hostname);

ALTER TABLE ONLY app.tenant_settings
    ADD CONSTRAINT tenant_settings_pkey PRIMARY KEY (tenant_id);

ALTER TABLE ONLY app.tenants
    ADD CONSTRAINT tenants_pkey PRIMARY KEY (id);

ALTER TABLE ONLY app.tenants
    ADD CONSTRAINT tenants_slug_unique UNIQUE (slug);

ALTER TABLE ONLY app.users
    ADD CONSTRAINT users_email_unique UNIQUE (email);

ALTER TABLE ONLY app.users
    ADD CONSTRAINT users_payload_user_id_unique UNIQUE (payload_user_id);

ALTER TABLE ONLY app.users
    ADD CONSTRAINT users_person_id_unique UNIQUE (person_id);

ALTER TABLE ONLY app.users
    ADD CONSTRAINT users_pkey PRIMARY KEY (id);

ALTER TABLE ONLY app.volunteers
    ADD CONSTRAINT volunteers_person_id_unique UNIQUE (person_id);

ALTER TABLE ONLY app.volunteers
    ADD CONSTRAINT volunteers_pkey PRIMARY KEY (id);

ALTER TABLE ONLY app.volunteers
    ADD CONSTRAINT volunteers_team_member_id_unique UNIQUE (team_member_id);

CREATE INDEX attendance_internal_event_idx ON app.attendance USING btree (internal_event_id);

CREATE UNIQUE INDEX attendance_person_internal_unique ON app.attendance USING btree (person_id, internal_event_id) WHERE (internal_event_id IS NOT NULL);

CREATE UNIQUE INDEX attendance_person_public_unique ON app.attendance USING btree (person_id, public_event_payload_id) WHERE (public_event_payload_id IS NOT NULL);

CREATE INDEX attendance_public_event_idx ON app.attendance USING btree (public_event_payload_id);

CREATE INDEX audit_log_at_idx ON app.audit_log USING btree (at DESC NULLS LAST);

CREATE INDEX audit_log_entity_idx ON app.audit_log USING btree (entity_type, entity_id);

CREATE UNIQUE INDEX case_pathways_name_unique ON app.case_pathways USING btree (tenant_id, lower(name));

CREATE INDEX cases_pathway_idx ON app.cases USING btree (pathway_id);

CREATE INDEX cases_person_idx ON app.cases USING btree (person_id);

CREATE INDEX cases_status_idx ON app.cases USING btree (status);

CREATE INDEX cases_worker_idx ON app.cases USING btree (case_worker_user_id);

CREATE INDEX directory_organisations_name_idx ON app.directory_organisations USING btree (lower(name));

CREATE INDEX donations_date_idx ON app.donations USING btree (date);

CREATE INDEX donations_donor_person_idx ON app.donations USING btree (donor_person_id);

CREATE UNIQUE INDEX donations_payment_intent_unique ON app.donations USING btree (tenant_id, stripe_payment_intent_id) WHERE (stripe_payment_intent_id IS NOT NULL);

CREATE INDEX donations_subscription_idx ON app.donations USING btree (tenant_id, stripe_subscription_id) WHERE (stripe_subscription_id IS NOT NULL);

CREATE INDEX internal_events_starts_at_idx ON app.internal_events USING btree (starts_at);

CREATE INDEX partners_email_idx ON app.partners USING btree (email);

CREATE INDEX partners_name_idx ON app.partners USING btree (lower(name));

CREATE INDEX people_email_idx ON app.people USING btree (email);

CREATE INDEX people_full_name_idx ON app.people USING btree (full_name);

CREATE INDEX people_postcode_idx ON app.people USING btree (lower(postcode));

CREATE INDEX person_consents_person_idx ON app.person_consents USING btree (person_id);

CREATE INDEX tenant_api_tokens_tenant_idx ON app.tenant_api_tokens USING btree (tenant_id);

CREATE INDEX tenant_api_tokens_user_idx ON app.tenant_api_tokens USING btree (user_id);

CREATE UNIQUE INDEX tenant_billing_customer_unique ON app.tenant_billing USING btree (stripe_customer_id) WHERE (stripe_customer_id IS NOT NULL);

CREATE UNIQUE INDEX tenant_domains_one_primary ON app.tenant_domains USING btree (tenant_id) WHERE is_primary;

CREATE INDEX tenant_domains_tenant_idx ON app.tenant_domains USING btree (tenant_id);

CREATE INDEX volunteers_show_on_website_idx ON app.volunteers USING btree (public_sort_order) WHERE show_on_website;

ALTER TABLE ONLY app.attendance
    ADD CONSTRAINT attendance_checked_in_by_user_id_users_id_fk FOREIGN KEY (checked_in_by_user_id) REFERENCES app.users(id) ON DELETE SET NULL;

ALTER TABLE ONLY app.attendance
    ADD CONSTRAINT attendance_internal_event_id_internal_events_id_fk FOREIGN KEY (internal_event_id) REFERENCES app.internal_events(id) ON DELETE CASCADE;

ALTER TABLE ONLY app.attendance
    ADD CONSTRAINT attendance_person_id_people_id_fk FOREIGN KEY (person_id) REFERENCES app.people(id) ON DELETE RESTRICT;

ALTER TABLE ONLY app.attendance
    ADD CONSTRAINT attendance_tenant_id_tenants_id_fk FOREIGN KEY (tenant_id) REFERENCES app.tenants(id);

ALTER TABLE ONLY app.audit_log
    ADD CONSTRAINT audit_log_actor_user_id_users_id_fk FOREIGN KEY (actor_user_id) REFERENCES app.users(id) ON DELETE SET NULL;

ALTER TABLE ONLY app.audit_log
    ADD CONSTRAINT audit_log_tenant_id_tenants_id_fk FOREIGN KEY (tenant_id) REFERENCES app.tenants(id);

ALTER TABLE ONLY app.case_pathways
    ADD CONSTRAINT case_pathways_tenant_id_tenants_id_fk FOREIGN KEY (tenant_id) REFERENCES app.tenants(id);

ALTER TABLE ONLY app.cases
    ADD CONSTRAINT cases_case_worker_user_id_users_id_fk FOREIGN KEY (case_worker_user_id) REFERENCES app.users(id) ON DELETE SET NULL;

ALTER TABLE ONLY app.cases
    ADD CONSTRAINT cases_created_by_user_id_users_id_fk FOREIGN KEY (created_by_user_id) REFERENCES app.users(id) ON DELETE SET NULL;

ALTER TABLE ONLY app.cases
    ADD CONSTRAINT cases_pathway_id_case_pathways_id_fk FOREIGN KEY (pathway_id) REFERENCES app.case_pathways(id) ON DELETE RESTRICT;

ALTER TABLE ONLY app.cases
    ADD CONSTRAINT cases_person_id_people_id_fk FOREIGN KEY (person_id) REFERENCES app.people(id) ON DELETE RESTRICT;

ALTER TABLE ONLY app.cases
    ADD CONSTRAINT cases_referral_partner_id_partners_id_fk FOREIGN KEY (referral_partner_id) REFERENCES app.partners(id) ON DELETE SET NULL;

ALTER TABLE ONLY app.cases
    ADD CONSTRAINT cases_tenant_id_tenants_id_fk FOREIGN KEY (tenant_id) REFERENCES app.tenants(id);

ALTER TABLE ONLY app.directory_organisations
    ADD CONSTRAINT directory_organisations_created_by_user_id_users_id_fk FOREIGN KEY (created_by_user_id) REFERENCES app.users(id) ON DELETE SET NULL;

ALTER TABLE ONLY app.directory_organisations
    ADD CONSTRAINT directory_organisations_tenant_id_tenants_id_fk FOREIGN KEY (tenant_id) REFERENCES app.tenants(id);

ALTER TABLE ONLY app.directory_organisations
    ADD CONSTRAINT directory_organisations_updated_by_user_id_users_id_fk FOREIGN KEY (updated_by_user_id) REFERENCES app.users(id) ON DELETE SET NULL;

ALTER TABLE ONLY app.donations
    ADD CONSTRAINT donations_donor_person_id_people_id_fk FOREIGN KEY (donor_person_id) REFERENCES app.people(id) ON DELETE RESTRICT;

ALTER TABLE ONLY app.donations
    ADD CONSTRAINT donations_tenant_id_tenants_id_fk FOREIGN KEY (tenant_id) REFERENCES app.tenants(id);

ALTER TABLE ONLY app.internal_events
    ADD CONSTRAINT internal_events_owner_user_id_users_id_fk FOREIGN KEY (owner_user_id) REFERENCES app.users(id) ON DELETE SET NULL;

ALTER TABLE ONLY app.internal_events
    ADD CONSTRAINT internal_events_tenant_id_tenants_id_fk FOREIGN KEY (tenant_id) REFERENCES app.tenants(id);

ALTER TABLE ONLY app.partners
    ADD CONSTRAINT partners_tenant_id_tenants_id_fk FOREIGN KEY (tenant_id) REFERENCES app.tenants(id);

ALTER TABLE ONLY app.people
    ADD CONSTRAINT people_owner_user_id_users_id_fk FOREIGN KEY (owner_user_id) REFERENCES app.users(id) ON DELETE SET NULL;

ALTER TABLE ONLY app.people
    ADD CONSTRAINT people_tenant_id_tenants_id_fk FOREIGN KEY (tenant_id) REFERENCES app.tenants(id);

ALTER TABLE ONLY app.person_consents
    ADD CONSTRAINT person_consents_person_id_people_id_fk FOREIGN KEY (person_id) REFERENCES app.people(id) ON DELETE CASCADE;

ALTER TABLE ONLY app.person_consents
    ADD CONSTRAINT person_consents_tenant_id_tenants_id_fk FOREIGN KEY (tenant_id) REFERENCES app.tenants(id);

ALTER TABLE ONLY app.tenant_api_tokens
    ADD CONSTRAINT tenant_api_tokens_tenant_id_tenants_id_fk FOREIGN KEY (tenant_id) REFERENCES app.tenants(id);

ALTER TABLE ONLY app.tenant_api_tokens
    ADD CONSTRAINT tenant_api_tokens_user_id_users_id_fk FOREIGN KEY (user_id) REFERENCES app.users(id) ON DELETE CASCADE;

ALTER TABLE ONLY app.tenant_billing
    ADD CONSTRAINT tenant_billing_referred_by_tenants_id_fk FOREIGN KEY (referred_by) REFERENCES app.tenants(id);

ALTER TABLE ONLY app.tenant_billing
    ADD CONSTRAINT tenant_billing_tenant_id_tenants_id_fk FOREIGN KEY (tenant_id) REFERENCES app.tenants(id);

ALTER TABLE ONLY app.tenant_domains
    ADD CONSTRAINT tenant_domains_tenant_id_tenants_id_fk FOREIGN KEY (tenant_id) REFERENCES app.tenants(id) ON DELETE CASCADE;

ALTER TABLE ONLY app.tenant_settings
    ADD CONSTRAINT tenant_settings_tenant_id_tenants_id_fk FOREIGN KEY (tenant_id) REFERENCES app.tenants(id);

ALTER TABLE ONLY app.tenant_settings
    ADD CONSTRAINT tenant_settings_updated_by_user_id_users_id_fk FOREIGN KEY (updated_by_user_id) REFERENCES app.users(id) ON DELETE SET NULL;

ALTER TABLE ONLY app.tenants
    ADD CONSTRAINT tenants_created_by_user_id_users_id_fk FOREIGN KEY (created_by_user_id) REFERENCES app.users(id) ON DELETE SET NULL;

ALTER TABLE ONLY app.users
    ADD CONSTRAINT users_person_id_people_id_fk FOREIGN KEY (person_id) REFERENCES app.people(id) ON DELETE SET NULL;

ALTER TABLE ONLY app.users
    ADD CONSTRAINT users_tenant_id_tenants_id_fk FOREIGN KEY (tenant_id) REFERENCES app.tenants(id);

ALTER TABLE ONLY app.volunteers
    ADD CONSTRAINT volunteers_person_id_people_id_fk FOREIGN KEY (person_id) REFERENCES app.people(id) ON DELETE RESTRICT;

ALTER TABLE ONLY app.volunteers
    ADD CONSTRAINT volunteers_tenant_id_tenants_id_fk FOREIGN KEY (tenant_id) REFERENCES app.tenants(id);

ALTER TABLE app.attendance ENABLE ROW LEVEL SECURITY;

CREATE POLICY attendance_tenant ON app.attendance USING (((tenant_id = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.platform'::text, true) = 'on'::text))) WITH CHECK (((tenant_id = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.platform'::text, true) = 'on'::text)));

ALTER TABLE app.case_pathways ENABLE ROW LEVEL SECURITY;

CREATE POLICY case_pathways_tenant ON app.case_pathways USING (((tenant_id = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.platform'::text, true) = 'on'::text))) WITH CHECK (((tenant_id = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.platform'::text, true) = 'on'::text)));

ALTER TABLE app.cases ENABLE ROW LEVEL SECURITY;

CREATE POLICY cases_tenant ON app.cases USING (((tenant_id = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.platform'::text, true) = 'on'::text))) WITH CHECK (((tenant_id = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.platform'::text, true) = 'on'::text)));

ALTER TABLE app.directory_organisations ENABLE ROW LEVEL SECURITY;

CREATE POLICY directory_organisations_tenant ON app.directory_organisations USING (((tenant_id = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.platform'::text, true) = 'on'::text))) WITH CHECK (((tenant_id = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.platform'::text, true) = 'on'::text)));

ALTER TABLE app.donations ENABLE ROW LEVEL SECURITY;

CREATE POLICY donations_tenant ON app.donations USING (((tenant_id = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.platform'::text, true) = 'on'::text))) WITH CHECK (((tenant_id = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.platform'::text, true) = 'on'::text)));

ALTER TABLE app.internal_events ENABLE ROW LEVEL SECURITY;

CREATE POLICY internal_events_tenant ON app.internal_events USING (((tenant_id = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.platform'::text, true) = 'on'::text))) WITH CHECK (((tenant_id = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.platform'::text, true) = 'on'::text)));

ALTER TABLE app.partners ENABLE ROW LEVEL SECURITY;

CREATE POLICY partners_tenant ON app.partners USING (((tenant_id = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.platform'::text, true) = 'on'::text))) WITH CHECK (((tenant_id = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.platform'::text, true) = 'on'::text)));

ALTER TABLE app.people ENABLE ROW LEVEL SECURITY;

CREATE POLICY people_tenant ON app.people USING (((tenant_id = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.platform'::text, true) = 'on'::text))) WITH CHECK (((tenant_id = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.platform'::text, true) = 'on'::text)));

ALTER TABLE app.person_consents ENABLE ROW LEVEL SECURITY;

CREATE POLICY person_consents_tenant ON app.person_consents USING (((tenant_id = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.platform'::text, true) = 'on'::text))) WITH CHECK (((tenant_id = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.platform'::text, true) = 'on'::text)));

ALTER TABLE app.tenant_api_tokens ENABLE ROW LEVEL SECURITY;

CREATE POLICY tenant_api_tokens_tenant ON app.tenant_api_tokens USING (((tenant_id = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.platform'::text, true) = 'on'::text))) WITH CHECK (((tenant_id = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.platform'::text, true) = 'on'::text)));

ALTER TABLE app.tenant_settings ENABLE ROW LEVEL SECURITY;

CREATE POLICY tenant_settings_tenant ON app.tenant_settings USING (((tenant_id = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.platform'::text, true) = 'on'::text))) WITH CHECK (((tenant_id = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.platform'::text, true) = 'on'::text)));

ALTER TABLE app.volunteers ENABLE ROW LEVEL SECURITY;

CREATE POLICY volunteers_tenant ON app.volunteers USING (((tenant_id = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.platform'::text, true) = 'on'::text))) WITH CHECK (((tenant_id = current_setting('app.tenant_id'::text, true)) OR (current_setting('app.platform'::text, true) = 'on'::text)));
