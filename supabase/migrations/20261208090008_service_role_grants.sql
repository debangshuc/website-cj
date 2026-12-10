-- FND-03 - Database foundation
-- Server-side grants. service_role is used only by the backend for Auth admin and
-- Storage operations; it never reaches the browser. It bypasses RLS, so table grants
-- are explicit here for clarity and for future non-bypass server roles.

grant usage on schema public to service_role;
grant all privileges on all tables in schema public to service_role;
grant all privileges on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;

alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant all on sequences to service_role;
alter default privileges in schema public grant execute on functions to service_role;
