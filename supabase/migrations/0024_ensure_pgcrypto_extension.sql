-- pgcrypto ships pre-enabled on Supabase's hosted and self-hosted platform
-- images (where gen_salt/crypt in seed.sql have always silently worked).
-- The vanilla Postgres image used by `supabase start` locally does not have
-- it enabled by default. Idempotent no-op everywhere it's already present.
create extension if not exists pgcrypto with schema extensions;
