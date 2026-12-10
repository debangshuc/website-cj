-- FND-03 - Database foundation
-- Required extensions for UUID generation, case-insensitive text and trigram search.
-- Extensions live in the dedicated `extensions` schema, which Supabase adds to the
-- database search_path for application roles.

create schema if not exists extensions;

create extension if not exists pgcrypto with schema extensions;
create extension if not exists citext with schema extensions;
create extension if not exists pg_trgm with schema extensions;
