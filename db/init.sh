#!/bin/sh
# Runs once, when the test database's container is first created (compose.yml). The API's role is the main app's
# spin_app: not a superuser and no BYPASSRLS, and it owns the tables, so forced row-level security applies to it as it
# does in production.
set -eu
psql -v ON_ERROR_STOP=1 -U postgres <<'SQL'
CREATE ROLE spin_app LOGIN NOSUPERUSER NOBYPASSRLS NOCREATEDB NOCREATEROLE PASSWORD 'spin_app';
CREATE DATABASE good_eggs_api_test OWNER spin_app;
\connect good_eggs_api_test
CREATE EXTENSION IF NOT EXISTS btree_gist;
SQL
PGPASSWORD=spin_app psql -v ON_ERROR_STOP=1 -q -U spin_app -d good_eggs_api_test -f /schema.sql
